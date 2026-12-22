"""Pathfinder AI — FastAPI Application Entrypoint (Render + Supabase PostgreSQL)."""

from __future__ import annotations

import logging

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import (
    adaptive,
    assessments,
    auth,
    careers,
    diagnosis,
    health,
    interviews,
    mentor,
    progress,
    projects,
    roadmap,
    skills,
    workspace,
)
from app.core.config import get_settings

settings = get_settings()
logging.basicConfig(level=getattr(logging, settings.log_level.upper(), logging.INFO))

app = FastAPI(
    title="Pathfinder AI API",
    version="1.0.0",
    description=(
        "Python FastAPI backend for Pathfinder AI backed by SQLAlchemy 2.0, "
        "Alembic, Supabase PostgreSQL, and the official Google Gen AI Python SDK."
    ),
)

# Explicit CORS allowlist (never '*' with credentials)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
)


# Match existing frontend `{ error: string }` response contract cleanly
@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"error": str(exc.detail)})


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    loc = ".".join(str(part) for part in first.get("loc", []) if part != "body")
    msg = first.get("msg", "Invalid request payload.")
    detail = f"{loc}: {msg}" if loc else msg
    return JSONResponse(status_code=422, content={"error": detail})


# Mount all modular APIRouters under /api
API_PREFIX = "/api"
app.include_router(health.router, prefix=API_PREFIX)
app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(workspace.router, prefix=API_PREFIX)
app.include_router(careers.router, prefix=API_PREFIX)
app.include_router(skills.router, prefix=API_PREFIX)
app.include_router(diagnosis.router, prefix=API_PREFIX)
app.include_router(assessments.router, prefix=API_PREFIX)
app.include_router(interviews.router, prefix=API_PREFIX)
app.include_router(projects.router, prefix=API_PREFIX)
app.include_router(roadmap.router, prefix=API_PREFIX)
app.include_router(roadmap.history_router, prefix=API_PREFIX)
app.include_router(mentor.router, prefix=API_PREFIX)
app.include_router(progress.router, prefix=API_PREFIX)
app.include_router(adaptive.router, prefix=API_PREFIX)


@app.get("/")
def root():
    return {"service": "Pathfinder AI API", "docs": "/docs", "health": "/api/health"}
