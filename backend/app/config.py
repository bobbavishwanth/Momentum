"""Runtime configuration, supplied through environment variables."""
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlparse

@dataclass(frozen=True)
class Settings:
    database_url: str = os.getenv("DATABASE_URL", "sqlite:///./data/momentum.db")
    environment: str = os.getenv("APP_ENV", "development")
    public_origin: str = os.getenv("PUBLIC_ORIGIN", "http://localhost:3000").rstrip("/")
    session_hours: int = int(os.getenv("SESSION_HOURS", "168"))

    google_client_id: str = field(default_factory=lambda: os.getenv("GOOGLE_CLIENT_ID", ""), repr=False)
    google_client_secret: str = field(default_factory=lambda: os.getenv("GOOGLE_CLIENT_SECRET", ""), repr=False)

    @property
    def google_calendar_configured(self) -> bool:
        origin = urlparse(self.public_origin)
        oauth_origin = origin.scheme == "https" or origin.hostname in {"localhost", "127.0.0.1", "::1"}
        return oauth_origin and bool(
            re.fullmatch(r"[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com", self.google_client_id)
            and re.fullmatch(r"[A-Za-z0-9._-]{1,256}", self.google_client_secret)
        )

    def validate(self) -> None:
        if self.environment not in {"production", "development", "test"}:
            raise ValueError("APP_ENV must be development, test or production")
        origin = urlparse(self.public_origin)
        if (origin.scheme not in {"http", "https"} or not origin.hostname
                or origin.username is not None or origin.path or origin.query or origin.fragment
                or "\\" in self.public_origin
                or any(c.isspace() for c in self.public_origin) or origin.port == 0):
            raise ValueError("PUBLIC_ORIGIN must be an HTTP(S) origin without credentials or path")
        if self.environment == "production" and origin.scheme != "https":
            raise ValueError("A production PUBLIC_ORIGIN must use HTTPS")
        if os.getenv("VERCEL") == "1":
            if self.environment != "production":
                raise ValueError("Vercel requires APP_ENV=production")
            if not self.database_url.startswith(("postgresql://", "postgres://")):
                raise ValueError("Vercel requires a persistent PostgreSQL DATABASE_URL")
        if self.session_hours <= 0:
            raise ValueError("SESSION_HOURS must be positive")

    @property
    def secure_cookie(self) -> bool:
        return self.environment == "production"

    @property
    def sqlite_file(self) -> Path:
        return Path(self.database_url.removeprefix("sqlite:///"))

settings = Settings()
