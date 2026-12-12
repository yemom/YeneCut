from __future__ import annotations

import os

os.environ.setdefault("YENECUT_ENGINE_TOKEN", "test-token")

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
client.headers.update({"X-YeneCut-Token": "test-token"})


def test_job_delete():
    response = client.post("/api/v1/transcription/jobs", json={"source_path": "/tmp/does-not-exist.wav"})
    # May fail validation at job creation? Endpoint creates job and schedules; returns queued.
    if response.status_code == 200:
        job_id = response.json()["job_id"]
        delete = client.delete(f"/api/v1/jobs/{job_id}")
        assert delete.status_code == 200


def test_job_manager_runs_blocking_work_without_blocking_event_loop():
    import asyncio
    import time

    from app.workers.jobs import JobManager

    manager = JobManager(max_workers=2)

    async def scenario():
        job = manager.create("silence")

        def slow_blocking(_job):
            time.sleep(0.15)
            return {"ok": True}

        health_pings = 0
        task = asyncio.create_task(manager.run(job, lambda j: manager.run_blocking(slow_blocking, j)))
        while not task.done():
            health_pings += 1
            await asyncio.sleep(0.02)
        await task
        return job, health_pings

    job, pings = asyncio.run(scenario())
    assert job.status == "completed"
    assert job.result == {"ok": True}
    assert pings >= 3


def test_job_manager_start_retains_task_until_completion():
    import asyncio

    from app.workers.jobs import JobManager

    manager = JobManager(max_workers=1)

    async def scenario():
        job = manager.create("silence")

        async def worker(_job):
            await asyncio.sleep(0.01)
            return {"ok": True}

        task = manager.start(job, worker)
        # The task must be strongly referenced while pending.
        assert task in manager._tasks
        await task
        return job

    job = asyncio.run(scenario())
    assert job.status == "completed"
    assert job.result == {"ok": True}
    assert manager._tasks == set()


def test_health_endpoint_responds_while_blocking_job_runs():
    import asyncio
    import time

    import httpx

    from app.main import app
    from app.workers import jobs as jobs_module

    async def scenario() -> float:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            job = jobs_module.job_manager.create("silence")

            def slow_blocking(_job):
                time.sleep(1.0)
                return {"ok": True}

            task = jobs_module.job_manager.start(
                job, lambda j: jobs_module.job_manager.run_blocking(slow_blocking, j)
            )
            started = time.monotonic()
            response = await client.get("/health")
            elapsed = time.monotonic() - started
            assert response.status_code == 200
            await task
            assert job.status == "completed"
            return elapsed

    elapsed = asyncio.run(scenario())
    # /health must not wait for the 1s blocking job.
    assert elapsed < 0.5, f"/health was blocked for {elapsed:.3f}s"


def _assert_endpoint_cancels_job(monkeypatch, module, worker_name: str, call_endpoint) -> None:
    import asyncio

    captured = {}
    real_create = module.job_manager.create

    def capturing_create(job_type):
        job = real_create(job_type)
        captured["job"] = job
        return job

    monkeypatch.setattr(module.job_manager, "create", capturing_create)

    started = asyncio.Event()

    async def slow_worker(job, request):
        started.set()
        await asyncio.sleep(3600)

    monkeypatch.setattr(module, worker_name, slow_worker)

    async def scenario():
        task = asyncio.create_task(call_endpoint())
        await started.wait()
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

    asyncio.run(scenario())
    assert captured["job"].cancelled is True


def test_transcription_sync_endpoint_cancels_job_on_disconnect(monkeypatch):
    from app.api.routes import transcription as route
    from app.schemas.models import TranscriptionRequest

    _assert_endpoint_cancels_job(
        monkeypatch,
        route,
        "_run_transcription",
        lambda: route.create_transcription_job(TranscriptionRequest(source_path="dummy.wav"), sync=True),
    )


def test_silence_sync_endpoint_cancels_job_on_disconnect(monkeypatch):
    from app.api.routes import silence as route
    from app.schemas.models import SilenceDetectionRequest

    _assert_endpoint_cancels_job(
        monkeypatch,
        route,
        "_run_silence",
        lambda: route.detect_silence(SilenceDetectionRequest(source_path="dummy.wav"), sync=True),
    )


def test_inference_concurrency_is_bounded():
    import threading
    import time

    from app.workers.jobs import JobManager

    manager = JobManager(max_inference_concurrency=1)
    lock = threading.Lock()
    active = 0
    peak = 0

    def work() -> None:
        nonlocal active, peak
        with manager.inference_slot():
            with lock:
                active += 1
                peak = max(peak, active)
            time.sleep(0.05)
            with lock:
                active -= 1

    threads = [threading.Thread(target=work) for _ in range(3)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert peak == 1  # never more than the configured slot count


def test_job_cancel_sets_thread_safe_event():
    from app.workers.jobs import JobManager

    manager = JobManager()
    job = manager.create("transcription")
    assert not job.cancel_event.is_set()
    job.cancel()
    assert job.cancelled is True
    assert job.cancel_event.is_set()
