"""Development letter model."""

from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class DevLetter(Base):
    __tablename__ = "dev_letters"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True, index=True
    )
    company_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("companies.id", ondelete="SET NULL"), nullable=True, index=True
    )
    email_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("emails.id", ondelete="SET NULL"), nullable=True, index=True
    )
    subject: Mapped[Optional[str]] = mapped_column(String(500), nullable=True, comment="邮件主题")
    recipient_email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, index=True, comment="收件人邮箱")
    cc: Mapped[Optional[str]] = mapped_column(Text, nullable=True, comment="抄送邮箱，逗号分隔")
    bcc: Mapped[Optional[str]] = mapped_column(Text, nullable=True, comment="密送邮箱，逗号分隔")
    content: Mapped[str] = mapped_column(Text, nullable=False)
    body_html: Mapped[Optional[str]] = mapped_column(Text, nullable=True, comment="排版后的 HTML 正文")
    message_id: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, comment="SMTP Message-ID")
    step: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, comment="步骤 1-6")
    language: Mapped[str] = mapped_column(String(10), default="en")  # en/de/fr/es/zh etc.
    template_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    ai_model: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    ai_prompt: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_sent: Mapped[bool] = mapped_column(default=False, index=True)
    sent_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, index=True)
    send_method: Mapped[str] = mapped_column(String(20), default="manual")  # manual / smtp
    progress: Mapped[str] = mapped_column(String(20), default="draft", index=True)  # draft/sent/replied/interested/negotiating/closed
    queue_status: Mapped[str] = mapped_column(String(20), default="draft", index=True, comment="draft/planned/queued/paused/sent")
    scheduled_for: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, index=True, comment="计划发送日期")
    priority: Mapped[int] = mapped_column(Integer, default=2, comment="优先级: 1=高, 2=中, 3=低")
    outreach_angle: Mapped[Optional[str]] = mapped_column(String(300), nullable=True, comment="针对该联系人的切入角度备忘")
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    employee: Mapped[Optional["Employee"]] = relationship("Employee", back_populates="dev_letters")
    company: Mapped[Optional["Company"]] = relationship("Company", back_populates="dev_letters")
    email: Mapped[Optional["Email"]] = relationship("Email", back_populates="dev_letters")
