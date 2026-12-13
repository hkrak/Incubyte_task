"""FastAPI dependencies for database sessions and bearer authentication."""

from typing import Annotated

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.database import get_session
from app.models import User
from app.security import decode_access_token

Database = Annotated[Session, Depends(get_session)]
bearer_scheme = HTTPBearer(auto_error=False)
Credentials = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)]


def get_current_user(db: Database, credentials: Credentials) -> User:
    """Resolve bearer JWT into a persisted User or raise 401."""
    unauthorized = HTTPException(
        status_code=401,
        detail="Invalid or expired token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None:
        raise unauthorized
    try:
        user_id = decode_access_token(credentials.credentials)
    except (jwt.InvalidTokenError, ValueError, TypeError):
        raise unauthorized from None
    user = db.get(User, user_id)
    if user is None:
        raise unauthorized
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_admin(user: CurrentUser) -> User:
    """Ensure the authenticated user has administrator privileges."""
    if not user.is_admin:
        raise HTTPException(status_code=403, detail="Administrator access required")
    return user


AdminUser = Annotated[User, Depends(require_admin)]


def require_event_manager(user: CurrentUser) -> User:
    """Ensure the authenticated user is an event owner or administrator."""
    if not (user.is_admin or user.is_owner):
        raise HTTPException(status_code=403, detail="Event owner or administrator access required")
    return user


EventManagerUser = Annotated[User, Depends(require_event_manager)]
