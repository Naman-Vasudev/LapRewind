import json
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi import Path as Param
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from imports import router

DATA = Path(__file__).parent / "data"
app = FastAPI()
app.include_router(router)
app.add_middleware(GZipMiddleware, minimum_size=256)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173","http://127.0.0.1:5173","http://localhost:8018","http://127.0.0.1:8018"], allow_methods=["GET"])


def serve(path, request=None):
    if not path.is_file():
        raise HTTPException(404, "Race data unavailable")
    response = FileResponse(path, media_type="application/json", stat_result=path.stat())
    response.headers["Cache-Control"] = "private, no-cache"
    if request and request.headers.get("if-none-match") == response.headers["etag"]:
        return Response(status_code=304, headers={"ETag": response.headers["etag"], "Cache-Control": "private, no-cache"})
    return response


@app.get("/api/races")
def races():
    result = []
    for path in sorted(DATA.glob("*/manifest.json"), reverse=True):
        m = json.loads(path.read_text(encoding="utf8"))
        result.append({key: m[key] for key in ("id", "title", "duration", "laps")})
    return result


@app.get("/api/race/{race_id}/manifest")
@app.get("/api/race/{race_id}/manifest.json")
def manifest(request: Request, race_id: str = Param(pattern=r"^(demo|[0-9]{4}_[0-9]{2})$")):
    return serve(DATA / race_id / "manifest.json", request)


@app.get("/api/race/{race_id}/chunk/{n}")
def chunk(
    request: Request,
    n: int = Param(ge=0), race_id: str = Param(pattern=r"^(demo|[0-9]{4}_[0-9]{2})$")
):
    return serve(DATA / race_id / "chunks" / f"chunk_{n}.json", request)


DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist-preview"
if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="app")
