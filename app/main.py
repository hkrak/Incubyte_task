"""FastAPI application factory and health endpoint."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routers import auth, bookings, events, holds, payments


def create_app() -> FastAPI:
    """Instantiate and configure the FastAPI application."""
    application = FastAPI(title="Event Ticket Booking", version="0.1.0")
    application.include_router(auth.router)
    application.include_router(events.router)
    application.include_router(bookings.router)
    application.include_router(holds.router)
    application.include_router(payments.router)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "X-Webhook-Signature"],
    )

    @application.get("/api/health")
    def health() -> dict[str, str]:
        """Liveness check."""
        return {"status": "ok"}

    return application


app = create_app()
