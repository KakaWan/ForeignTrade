"""Pydantic schemas for Development Letter."""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


class DevLetterGenerate(BaseModel):
    """Request to generate a development letter using AI."""
    employee_id: Optional[int] = None
    company_id: Optional[int] = None
    company_name: Optional[str] = None
    company_industry: Optional[str] = None
    employee_name: Optional[str] = None
    employee_position: Optional[str] = None
    sender_profile_id: Optional[int] = None
    step: Optional[int] = None
    language: str = "en"
    custom_prompt: Optional[str] = None
    template_name: Optional[str] = None
    template_content: Optional[str] = None


class DevLetterCreate(BaseModel):
    employee_id: Optional[int] = None
    company_id: Optional[int] = None
    email_id: Optional[int] = None
    subject: Optional[str] = None
    recipient_email: Optional[str] = None
    cc: Optional[str] = None
    bcc: Optional[str] = None
    content: str = ""
    body_html: Optional[str] = None
    step: Optional[int] = None
    language: str = "en"
    template_name: Optional[str] = None
    ai_model: Optional[str] = None
    ai_prompt: Optional[str] = None
    is_sent: bool = False
    send_method: str = "manual"
    queue_status: str = "draft"  # draft / planned / queued / paused / sent
    scheduled_for: Optional[datetime] = None
    priority: int = 2
    outreach_angle: Optional[str] = None
    notes: Optional[str] = None


class DevLetterUpdate(BaseModel):
    employee_id: Optional[int] = None
    company_id: Optional[int] = None
    email_id: Optional[int] = None
    subject: Optional[str] = None
    recipient_email: Optional[str] = None
    cc: Optional[str] = None
    bcc: Optional[str] = None
    content: Optional[str] = None
    body_html: Optional[str] = None
    step: Optional[int] = None
    language: Optional[str] = None
    is_sent: Optional[bool] = None
    send_method: Optional[str] = None
    progress: Optional[str] = None
    queue_status: Optional[str] = None
    scheduled_for: Optional[datetime] = None
    priority: Optional[int] = None
    outreach_angle: Optional[str] = None
    notes: Optional[str] = None


class DevLetterBatchUpdate(BaseModel):
    ids: list[int] = Field(..., min_length=1)
    queue_status: Optional[str] = None
    scheduled_for: Optional[datetime] = None
    priority: Optional[int] = None


class DevLetterBatchDelete(BaseModel):
    ids: list[int] = Field(..., min_length=1)


class DevLetterRead(BaseModel):
    id: int
    employee_id: Optional[int] = None
    company_id: Optional[int] = None
    email_id: Optional[int] = None
    employee_name: Optional[str] = None
    employee_position: Optional[str] = None
    company_name: Optional[str] = None
    subject: Optional[str] = None
    recipient_email: Optional[str] = None
    cc: Optional[str] = None
    bcc: Optional[str] = None
    content: str
    body_html: Optional[str] = None
    message_id: Optional[str] = None
    step: Optional[int] = None
    language: str = "en"
    template_name: Optional[str] = None
    ai_model: Optional[str] = None
    is_sent: bool = False
    sent_at: Optional[datetime] = None
    send_method: str = "manual"
    progress: str = "draft"
    queue_status: str = "draft"
    scheduled_for: Optional[datetime] = None
    priority: int = 2
    outreach_angle: Optional[str] = None
    company_cooldown_warning: Optional[str] = None
    company_replied_warning: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class CompanyPlanSummary(BaseModel):
    company_id: int
    cooldown_days: int
    in_cooldown: bool
    last_sent_at: Optional[datetime] = None
    last_employee_name: Optional[str] = None
    next_safe_date: datetime
    replied_colleagues: list[str] = []
    active_queue_count: int = 0


class EmailSendRequest(BaseModel):
    """Request to send a development letter via SMTP with compliance guardrails."""
    letter_id: Optional[int] = None
    employee_id: Optional[int] = None
    company_id: Optional[int] = None
    email_id: Optional[int] = None
    sender_profile_id: Optional[int] = None
    to_email: str = Field(..., min_length=3, max_length=255)
    cc: Optional[str] = None
    bcc: Optional[str] = None
    reply_to: Optional[str] = None
    from_name: Optional[str] = None
    subject: str = Field(..., min_length=1, max_length=500)
    content: str = Field(..., min_length=1)
    body_html: Optional[str] = None
    step: Optional[int] = None
    language: str = "en"
    template_name: Optional[str] = None
    append_opt_out: Optional[bool] = None
    is_test: bool = False  # True = send test email to self, bypasses recipient cooldown & doesn't advance CRM status


class SpamCheckRequest(BaseModel):
    """Request for pre-send deliverability & spam-risk check."""
    subject: str = ""
    content: str = ""
    body_html: Optional[str] = None
    to_email: Optional[str] = None
    company_id: Optional[int] = None
    employee_id: Optional[int] = None
    append_opt_out: Optional[bool] = None


class SpamCheckIssue(BaseModel):
    level: str  # error / warning / info
    code: str
    message: str
    suggestion: str


class SpamCheckResponse(BaseModel):
    score: int  # 0 - 100
    risk_level: str  # low / medium / high
    can_send: bool
    issues: list[SpamCheckIssue]
    quota: dict
    recipient_cooldown_seconds: int = 0


class SendQuotaStatus(BaseModel):
    smtp_configured: bool
    smtp_user: str
    sent_today: int
    daily_limit: int
    sent_last_hour: int
    hourly_limit: int
    min_interval_seconds: int
    wait_seconds: int
    recipient_cooldown_hours: int
    can_send_now: bool
    block_reason: Optional[str] = None
