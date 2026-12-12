from __future__ import annotations

import asyncio
import os
import threading
import time
import uuid
from collections.abc import Awaitable, Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any, TypeVar

from app.config import settings
from app.core.exceptions import JobCancelledError, JobNotFoundError

T = TypeVar("T")


@dataclass
class Job:
    job_id: str
    job_type: str
    status: str = "queued"
    progress: float = 0.0
    result: dict[str, Any] | None = None
    error: str | None = None
    created_at: float = field(default_factory=time.time)
    _cancel_event: asyncio.Event = field(default_factory=asyncio.Event)
    _thread_cancel_event: threading.Event = field(default_factory=threading.Event)

    def cancel(self) -> None:
        self._thread_cancel_event.set()
        self._cancel_event.set()

    @property
    def cancelled(self) -> bool:
        return self._thread_cancel_event.is_set() or self._cancel_event.is_set()

    @property
    def cancel_event(self) -> threading.Event:
        """Thread-safe cancellation event polled by worker threads and FFmpeg."""
        return self._thread_cancel_event

    def check_cancelled(self) -> None:
        if self.cancelled:
            raise JobCancelledError(f"Job {self.job_id} was cancelled")


class JobManager:
    def __init__(
        self,
        max_jobs: int = 100,
        ttl_seconds: float = 3600.0,
        timeout_seconds: float = 3600.0,
        max_workers: int | None = None,
        max_inference_concurrency: int | None = None,
    ) -> None:
        self._jobs: dict[str, Job] = {}
        self.max_jobs = max_jobs
        self.ttl_seconds = ttl_seconds
        self.timeout_seconds = timeout_seconds
        workers = max_workers if max_workers is not None else max(1, min(4, (os.cpu_count() or 2)))
        self._max_workers = max(1, workers)
        self._executor = ThreadPoolExecutor(max_workers=self._max_workers, thread_name_prefix="yenecut-worker")
        # Whisper/VAD models are large: bound how many run at once independently
        # of the general worker pool to avoid loading one model per thread.
        self._inference_slots = threading.BoundedSemaphore(max(1, max_inference_concurrency or 1))
        # Strong references to fire-and-forget jobs. Without this, asyncio may
        # garbage-collect a pending Task and silently cancel the job.
        self._tasks: set[asyncio.Task[Any]] = set()

    @property
    def max_workers(self) -> int:
        return self._max_workers

    @contextmanager
    def inference_slot(self) -> Iterator[None]:
        """Bound concurrent CPU/GPU-heavy inference (blocking, thread-safe)."""
        with self._inference_slots:
            yield

    async def run_blocking(self, fn: Callable[..., T], *args: Any) -> T:
        """Execute blocking CPU/FFmpeg/ML work in the bounded worker pool."""
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self._executor, fn, *args)

    def _prune_expired(self) -> None:
        now = time.time()
        # Remove jobs older than TTL if completed or failed
        expired = [
            jid
            for jid, j in self._jobs.items()
            if j.status in ("completed", "failed", "cancelled", "timed_out") and (now - j.created_at) > self.ttl_seconds
        ]
        for jid in expired:
            self._jobs.pop(jid, None)

        # If still over max_jobs, remove oldest completed jobs
        if len(self._jobs) > self.max_jobs:
            completed = sorted(
                [j for j in self._jobs.values() if j.status in ("completed", "failed", "cancelled", "timed_out")],
                key=lambda j: j.created_at,
            )
            for j in completed[: len(self._jobs) - self.max_jobs]:
                self._jobs.pop(j.job_id, None)

    def create(self, job_type: str) -> Job:
        self._prune_expired()
        job = Job(job_id=str(uuid.uuid4()), job_type=job_type)
        self._jobs[job.job_id] = job
        return job

    def get(self, job_id: str) -> Job:
        job = self._jobs.get(job_id)
        if job is None:
            raise JobNotFoundError(f"Unknown job: {job_id}")
        return job

    def list(self) -> list[Job]:
        self._prune_expired()
        return list(self._jobs.values())

    async def run(self, job: Job, worker: Callable[[Job], Awaitable[Any]]) -> None:
        job.status = "running"
        try:
            result = await asyncio.wait_for(worker(job), timeout=self.timeout_seconds)
            if job.cancelled:
                job.status = "cancelled"
            else:
                job.status = "completed"
                job.result = result if isinstance(result, dict) else {"value": result}
                job.progress = 1.0
        except TimeoutError:
            job.cancel()
            job.status = "timed_out"
            job.error = f"Job timed out after {self.timeout_seconds} seconds"
        except JobCancelledError:
            job.status = "cancelled"
        except Exception as exc:  # noqa: BLE001
            job.status = "failed"
            job.error = str(exc)

    def start(self, job: Job, worker: Callable[[Job], Awaitable[Any]]) -> asyncio.Task[Any]:
        """Schedule ``run(job, worker)`` and retain the Task until it finishes.

        Must be called from the running event loop. Returns the Task so callers
        can await it in tests if needed.
        """
        task = asyncio.create_task(self.run(job, worker), name=f"yenecut-job-{job.job_id}")
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return task

    def delete(self, job_id: str) -> None:
        job = self._jobs.pop(job_id, None)
        if job is not None and job.status in ("queued", "running"):
            job.cancel()


job_manager = JobManager(max_inference_concurrency=settings.max_inference_concurrency)
