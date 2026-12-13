"""Pydantic schemas for request validation and response serialization."""

from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, StringConstraints

NormalizedEmail = Annotated[
    EmailStr,
    BeforeValidator(lambda v: v.strip().lower() if isinstance(v, str) else v),
]
TrimmedName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class StrictInputModel(BaseModel):
    """Base model for incoming payloads; rejects unrecognized fields."""

    model_config = ConfigDict(extra="forbid")


class RegisterInput(StrictInputModel):
    """Public attendee registration payload."""

    name: TrimmedName
    email: NormalizedEmail
    password: str = Field(min_length=10, max_length=128)


class LoginInput(StrictInputModel):
    """Credential login payload."""

    email: NormalizedEmail
    password: str = Field(min_length=1, max_length=128)


class UserOutput(BaseModel):
    """Public user profile representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    email: str
    is_admin: bool


class TokenOutput(BaseModel):
    """Bearer JWT response."""

    access_token: str
    token_type: str = "bearer"
