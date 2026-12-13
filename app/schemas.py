"""Pydantic schemas for request validation and response serialization."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    model_validator,
)

NormalizedEmail = Annotated[
    EmailStr,
    BeforeValidator(lambda v: v.strip().lower() if isinstance(v, str) else v),
]
TrimmedName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Category = Literal["concert", "conference", "sports", "theatre"]
Money = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2, allow_inf_nan=False)]
PositiveCount = Annotated[int, Field(strict=True, ge=1, le=1_000_000)]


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


class EventInput(StrictInputModel):
    """Event create/update payload; codes are normalized to uppercase."""

    event_code: Annotated[
        str,
        StringConstraints(strip_whitespace=True, to_upper=True, min_length=1, max_length=40),
    ]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    venue: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    category: Category
    starts_at: AwareDatetime
    ticket_price: Money
    seats_available: int = Field(strict=True, ge=0, le=1_000_000)


class EventOutput(EventInput):
    """Serialized event response."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    seats_available: int


class AddSeatsInput(StrictInputModel):
    """Payload to add seat inventory to an existing event."""

    seats: PositiveCount


class EventFilters(StrictInputModel):
    """Optional search filters and pagination parameters."""

    name: str | None = Field(default=None, min_length=1, max_length=160)
    venue: str | None = Field(default=None, min_length=1, max_length=200)
    category: Category | None = None
    date_from: AwareDatetime | None = None
    date_to: AwareDatetime | None = None
    min_price: Money | None = None
    max_price: Money | None = None
    limit: int = Field(default=24, ge=1, le=100)
    offset: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def validate_ranges(self) -> Self:
        """Reject inverted date or price intervals."""
        if (
            self.date_from is not None
            and self.date_to is not None
            and self.date_from > self.date_to
        ):
            raise ValueError("date_from must be before or equal to date_to")
        if (
            self.min_price is not None
            and self.max_price is not None
            and self.min_price > self.max_price
        ):
            raise ValueError("min_price must be less than or equal to max_price")
        return self


class BookingInput(StrictInputModel):
    """Ticket reservation payload."""

    tickets: PositiveCount


class BookingOutput(BaseModel):
    """Serialized booking response."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    event_id: UUID
    tickets: int
    total_price: Decimal
    booked_at: datetime
    status: Literal["confirmed", "cancelled"]
    event: EventOutput
