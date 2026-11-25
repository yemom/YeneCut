from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.core.security import authorize_media_path, authorize_output_root, verify_token

router = APIRouter(dependencies=[Depends(verify_token)])


class AuthorizeMediaRequest(BaseModel):
    path: str


class AuthorizeOutputRequest(BaseModel):
    directory: str


@router.post("/security/authorize-media")
def authorize_media_endpoint(request: AuthorizeMediaRequest) -> dict:
    resolved = authorize_media_path(request.path)
    return {"authorized": True, "path": str(resolved)}


@router.post("/security/authorize-output")
def authorize_output_endpoint(request: AuthorizeOutputRequest) -> dict:
    resolved = authorize_output_root(request.directory)
    return {"authorized": True, "directory": str(resolved)}
