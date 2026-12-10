"""Settings API endpoints for application configuration."""

import logging
from typing import Optional

from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import save_config, settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/settings", tags=["settings"])

_SECRET_FIELDS = {"anthropic_api_key", "openai_api_key", "smtp_password"}


class SettingsResponse(BaseModel):
    """Settings exposed to the frontend (keys masked)."""
    ai_provider: str
    ai_configured: bool
    anthropic_api_key: str  # masked
    anthropic_base_url: str
    anthropic_model: str
    openai_api_key: str  # masked
    openai_base_url: str
    openai_model: str
    ai_max_tokens: int
    ai_temperature: float
    db_engine: str
    email_verify_timeout: int
    email_verify_max_concurrent: int
    email_verify_mode: str
    email_verify_rate_limit: int
    email_deduce_template_group: str
    email_deduce_mode: str
    default_page_size: int
    smtp_host: str
    smtp_port: int
    smtp_user: str
    smtp_password: str  # masked
    smtp_use_tls: bool
    smtp_configured: bool
    smtp_from_name: str
    smtp_reply_to: str
    smtp_daily_limit: int
    smtp_hourly_limit: int
    smtp_min_interval_seconds: int
    smtp_recipient_cooldown_hours: int
    smtp_company_cooldown_days: int
    smtp_append_opt_out: bool
    smtp_opt_out_text: str
    email_copy_format: str
    backup_enabled: bool
    backup_interval: int
    backup_unit: str
    backup_keep_count: int


class SettingsUpdate(BaseModel):
    """Updatable settings."""
    ai_provider: Optional[str] = None
    anthropic_api_key: Optional[str] = None
    anthropic_base_url: Optional[str] = None
    anthropic_model: Optional[str] = None
    openai_api_key: Optional[str] = None
    openai_base_url: Optional[str] = None
    openai_model: Optional[str] = None
    ai_max_tokens: Optional[int] = None
    ai_temperature: Optional[float] = None
    email_verify_timeout: Optional[int] = None
    email_verify_max_concurrent: Optional[int] = None
    email_verify_mode: Optional[str] = None
    email_verify_rate_limit: Optional[int] = None
    email_deduce_template_group: Optional[str] = None
    email_deduce_mode: Optional[str] = None
    default_page_size: Optional[int] = None
    smtp_host: Optional[str] = None
    smtp_port: Optional[int] = None
    smtp_user: Optional[str] = None
    smtp_password: Optional[str] = None
    smtp_use_tls: Optional[bool] = None
    smtp_from_name: Optional[str] = None
    smtp_reply_to: Optional[str] = None
    smtp_daily_limit: Optional[int] = None
    smtp_hourly_limit: Optional[int] = None
    smtp_min_interval_seconds: Optional[int] = None
    smtp_recipient_cooldown_hours: Optional[int] = None
    smtp_company_cooldown_days: Optional[int] = None
    smtp_append_opt_out: Optional[bool] = None
    smtp_opt_out_text: Optional[str] = None
    email_copy_format: Optional[str] = None
    backup_enabled: Optional[bool] = None
    backup_interval: Optional[int] = None
    backup_unit: Optional[str] = None
    backup_keep_count: Optional[int] = None


class TestSmtpRequest(BaseModel):
    send_test_email: bool = False


def _mask(value: Optional[str], visible: int = 4) -> str:
    """Mask a secret, showing only the last N characters."""
    if not value:
        return ""
    if len(value) <= visible:
        return "****"
    return "*" * (len(value) - visible) + value[-visible:]


def _build_settings_response() -> SettingsResponse:
    return SettingsResponse(
        ai_provider=settings.ai_provider,
        ai_configured=bool(
            settings.anthropic_api_key if settings.ai_provider == "anthropic"
            else settings.openai_api_key
        ),
        anthropic_api_key=_mask(settings.anthropic_api_key),
        anthropic_base_url=settings.anthropic_base_url,
        anthropic_model=settings.anthropic_model,
        openai_api_key=_mask(settings.openai_api_key),
        openai_base_url=settings.openai_base_url,
        openai_model=settings.openai_model,
        ai_max_tokens=settings.ai_max_tokens,
        ai_temperature=settings.ai_temperature,
        db_engine=settings.db_engine,
        email_verify_timeout=settings.email_verify_timeout,
        email_verify_max_concurrent=settings.email_verify_max_concurrent,
        email_verify_mode=settings.email_verify_mode,
        email_verify_rate_limit=settings.email_verify_rate_limit,
        email_deduce_template_group=settings.email_deduce_template_group,
        email_deduce_mode=settings.email_deduce_mode,
        default_page_size=settings.default_page_size,
        smtp_host=settings.smtp_host or "",
        smtp_port=settings.smtp_port,
        smtp_user=settings.smtp_user or "",
        smtp_password=_mask(settings.smtp_password),
        smtp_use_tls=settings.smtp_use_tls,
        smtp_configured=bool(settings.smtp_host and settings.smtp_user and settings.smtp_password),
        smtp_from_name=settings.smtp_from_name or "",
        smtp_reply_to=settings.smtp_reply_to or "",
        smtp_daily_limit=settings.smtp_daily_limit,
        smtp_hourly_limit=settings.smtp_hourly_limit,
        smtp_min_interval_seconds=settings.smtp_min_interval_seconds,
        smtp_recipient_cooldown_hours=settings.smtp_recipient_cooldown_hours,
        smtp_company_cooldown_days=settings.smtp_company_cooldown_days,
        smtp_append_opt_out=settings.smtp_append_opt_out,
        smtp_opt_out_text=settings.smtp_opt_out_text,
        email_copy_format=settings.email_copy_format,
        backup_enabled=settings.backup_enabled,
        backup_interval=settings.backup_interval,
        backup_unit=settings.backup_unit,
        backup_keep_count=settings.backup_keep_count,
    )


@router.get("/", response_model=SettingsResponse)
async def get_settings():
    """Get current settings (secrets are masked)."""
    return _build_settings_response()


@router.put("/", response_model=SettingsResponse)
async def update_settings(body: SettingsUpdate):
    """Update settings: apply to memory + persist to config.json."""
    raw_data = body.model_dump(exclude_unset=True)
    # Prevent masked placeholder values ("****...") from overwriting real secrets
    update_data = {}
    for field, value in raw_data.items():
        if field in _SECRET_FIELDS and isinstance(value, str) and value.startswith("****"):
            continue
        update_data[field] = value

    if update_data:
        for field, value in update_data.items():
            if hasattr(settings, field):
                setattr(settings, field, value)

        save_config(update_data)

        backup_keys = {"backup_enabled", "backup_interval", "backup_unit", "backup_keep_count"}
        if backup_keys & set(update_data.keys()):
            from app.services.backup import restart_backup_scheduler
            restart_backup_scheduler()

    return _build_settings_response()


@router.post("/test-ai")
async def test_ai_connection():
    """Test the AI API connection by generating a simple response."""
    if settings.ai_provider == "anthropic":
        if not settings.anthropic_api_key:
            return {"success": False, "error": "未配置 Anthropic API Key，请在 AI 配置中填入 Key"}
    elif settings.ai_provider == "openai":
        if not settings.openai_api_key:
            return {"success": False, "error": "未配置 OpenAI API Key，请在 AI 配置中填入 Key"}

    try:
        from app.services.ai_service import generate_dev_letter
        result = await generate_dev_letter(
            company_name="Test Company",
            company_industry="Technology",
            employee_name="John Doe",
            employee_position="CTO",
            language="en",
        )
        return {"success": True, "response": result}
    except ValueError as e:
        return {"success": False, "error": str(e)}
    except Exception as e:
        return {"success": False, "error": f"{type(e).__name__}: {e}"}


@router.post("/test-smtp")
async def test_smtp(body: TestSmtpRequest = TestSmtpRequest()):
    """Test configured SMTP server connectivity and credentials."""
    from app.services.email_sender import test_smtp_connection
    return await test_smtp_connection(send_test_email=body.send_test_email)


@router.get("/smtp-dns-check")
async def smtp_dns_check():
    """Inspect MX / SPF / DMARC DNS records for the configured SMTP sender domain."""
    from app.services.email_sender import check_sender_domain_dns
    return await check_sender_domain_dns()
