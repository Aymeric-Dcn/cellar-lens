"""Application factory. Run with: uvicorn cellarlens.main:create_app --factory"""

from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI, Request, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .ai.base import AIProvider
from .ai.factory import make_provider
from .completion import Completion
from .config import Settings, get_settings
from .db import make_engine, make_sessions
from .routers import bottles, cellar, photos, racks, readings, room, sommelier, wines
from .security import COOKIE, SESSION_SECONDS, Guard, require_login


class LoginIn(BaseModel):
    password: str


def create_app(settings: Settings | None = None, ai: AIProvider | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Only when really serving: the importer builds an app too.
        app.state.completion.resume()
        with app.state.sessions() as session:
            wines.refresh_windows(session)
        yield

    app = FastAPI(
        title="CellarLens",
        version="0.1.0",
        docs_url="/api/docs",
        redoc_url=None,
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.sessions = make_sessions(make_engine(settings.data_dir))
    app.state.photo_dir = settings.data_dir / "photos"
    app.state.guard = Guard(settings.cellar_password, settings.data_dir)
    app.state.ai = ai or make_provider(settings)
    app.state.completion = Completion(app.state.sessions, app.state.ai, app.state.photo_dir)

    public = APIRouter(prefix="/api", tags=["session"])

    @public.get("/session")
    def read_session(request: Request):
        """Public, so the app knows whether to show the password screen."""
        return {
            "signed_in": app.state.guard.accepts(request.cookies.get(COOKIE)),
            "ai": app.state.ai is not None,
            "can_value": app.state.ai is not None and app.state.ai.can_value,
            "keep_above": settings.keep_above,
        }

    @public.post("/session", status_code=204)
    def sign_in(body: LoginIn, request: Request, response: Response):
        response.set_cookie(
            COOKIE,
            app.state.guard.login(body.password),
            max_age=SESSION_SECONDS,
            httponly=True,
            samesite="strict",
            secure=request.url.scheme == "https",
        )

    private = APIRouter(prefix="/api", dependencies=[Depends(require_login)])
    for module in (cellar, racks, wines, bottles, photos, readings, room, sommelier):
        private.include_router(module.router)

    app.include_router(public)
    app.include_router(private)
    if settings.static_dir.is_dir():
        app.mount("/", StaticFiles(directory=settings.static_dir, html=True), name="app")
    return app
