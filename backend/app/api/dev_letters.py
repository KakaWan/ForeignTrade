"""Development letter API endpoints (AI generation, custom compose, SMTP send & guardrails)."""

import logging
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.models.company import Company
from app.models.dev_letter import DevLetter
from app.models.employee import Employee
from app.models.sender_profile import SenderProfile
from app.schemas.dev_letter import (
    DevLetterCreate,
    DevLetterGenerate,
    DevLetterRead,
    DevLetterUpdate,
    EmailSendRequest,
    SendQuotaStatus,
    SpamCheckRequest,
    SpamCheckResponse,
)
from app.services.ai_service import (
    build_data_map,
    generate_dev_letter,
    generate_letter_from_template,
    render_preview,
)
from app.services.email_sender import (
    analyze_deliverability,
    check_recipient_cooldown,
    get_send_quota_status,
    send_email_smtp,
)
from app.services.product_catalog import format_products_for_letter, load_company_products

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/dev-letters", tags=["dev-letters"])


async def _sync_employee_on_sent(
    db: AsyncSession,
    employee_id: Optional[int],
    step: Optional[int],
) -> None:
    """Advance employee's contact_status, letter_step, and last_contacted_at when a letter is sent."""
    if not employee_id:
        return
    emp = await db.get(Employee, employee_id)
    if not emp:
        return
    now = datetime.utcnow()
    emp.last_contacted_at = now
    if step and step > (emp.letter_step or 0):
        emp.letter_step = step
    if emp.contact_status == "new":
        emp.contact_status = "contacting"


async def _enrich_letter(db: AsyncSession, letter: DevLetter) -> DevLetterRead:
    data = DevLetterRead.model_validate(letter)
    if letter.employee_id:
        emp = await db.get(Employee, letter.employee_id)
        if emp:
            data.employee_name = emp.full_name
    if letter.company_id:
        comp = await db.get(Company, letter.company_id)
        if comp:
            data.company_name = comp.name
    return data


@router.get("/default-prompt")
async def get_default_prompt():
    """Get the default AI system prompt for letter generation."""
    from app.services.ai_service import DEFAULT_SYSTEM_PROMPT
    return {"prompt": DEFAULT_SYSTEM_PROMPT}


@router.get("/quota", response_model=SendQuotaStatus)
async def get_quota(db: AsyncSession = Depends(get_db)):
    """Get current SMTP sending quota and rate-limit status."""
    status = await get_send_quota_status(db)
    return SendQuotaStatus(**status)


@router.post("/spam-check", response_model=SpamCheckResponse)
async def spam_check(
    body: SpamCheckRequest,
    db: AsyncSession = Depends(get_db),
):
    """Run pre-send deliverability & anti-spam compliance check."""
    result = await analyze_deliverability(
        subject=body.subject,
        content=body.content,
        body_html=body.body_html,
        to_email=body.to_email,
        append_opt_out=body.append_opt_out,
        db=db,
    )
    return SpamCheckResponse(**result)


@router.post("/send", response_model=DevLetterRead)
async def send_letter_via_smtp(
    body: EmailSendRequest,
    db: AsyncSession = Depends(get_db),
):
    """Send an email via SMTP with anti-spam guardrails and save/update DevLetter."""
    # 1. Quota & cooldown checks (test email skips recipient cooldown and daily limit only if self-test? Still require SMTP config)
    quota = await get_send_quota_status(db)
    if not quota["smtp_configured"]:
        raise HTTPException(status_code=400, detail=quota["block_reason"])

    if not body.is_test:
        if not quota["can_send_now"]:
            raise HTTPException(status_code=429, detail=quota["block_reason"])
        cooldown = await check_recipient_cooldown(db, body.to_email)
        if cooldown > 0:
            hours_left = round(cooldown / 3600, 1)
            raise HTTPException(
                status_code=429,
                detail=f"该收件人在最近 {settings.smtp_recipient_cooldown_hours} 小时内已发送过邮件（剩余冷却约 {hours_left} 小时），为避免被投诉已拦截。",
            )

    # Resolve sender display name from sender profile if not explicitly provided
    from_name = body.from_name
    reply_to = body.reply_to
    if body.sender_profile_id and (not from_name or not reply_to):
        profile = await db.get(SenderProfile, body.sender_profile_id)
        if profile:
            if not from_name:
                from_name = profile.contact_person or profile.company_name
            if not reply_to and profile.email:
                reply_to = profile.email

    # 2. Send via SMTP
    try:
        message_id, final_plain, final_html = await send_email_smtp(
            to_email=body.to_email,
            subject=body.subject,
            content=body.content,
            body_html=body.body_html,
            cc=body.cc,
            bcc=body.bcc,
            reply_to=reply_to,
            from_name=from_name,
            append_opt_out=False if body.is_test else body.append_opt_out,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"SMTP send failed: {e}", exc_info=True)
        raise HTTPException(status_code=502, detail=f"邮件发送失败: {e}")

    # Test email: don't mutate CRM letter history or contact_status
    if body.is_test:
        now = datetime.utcnow()
        return DevLetterRead(
            id=0,
            employee_id=body.employee_id,
            company_id=body.company_id,
            subject=body.subject,
            recipient_email=body.to_email,
            cc=body.cc,
            bcc=body.bcc,
            content=final_plain,
            body_html=final_html,
            message_id=message_id,
            step=body.step,
            language=body.language,
            template_name=body.template_name,
            is_sent=True,
            sent_at=now,
            send_method="smtp",
            progress="sent",
            created_at=now,
            updated_at=now,
        )

    # 3. Persist or update DevLetter record
    now = datetime.utcnow()
    letter: Optional[DevLetter] = None
    if body.letter_id:
        letter = await db.get(DevLetter, body.letter_id)

    if letter:
        letter.subject = body.subject
        letter.recipient_email = body.to_email.strip()
        letter.cc = body.cc
        letter.bcc = body.bcc
        letter.content = final_plain
        letter.body_html = final_html
        letter.message_id = message_id
        letter.is_sent = True
        letter.sent_at = now
        letter.send_method = "smtp"
        if letter.progress == "draft":
            letter.progress = "sent"
        if body.step:
            letter.step = body.step
        if body.employee_id:
            letter.employee_id = body.employee_id
        if body.company_id:
            letter.company_id = body.company_id
        if body.email_id:
            letter.email_id = body.email_id
    else:
        letter = DevLetter(
            employee_id=body.employee_id,
            company_id=body.company_id,
            email_id=body.email_id,
            subject=body.subject,
            recipient_email=body.to_email.strip(),
            cc=body.cc,
            bcc=body.bcc,
            content=final_plain,
            body_html=final_html,
            message_id=message_id,
            step=body.step,
            language=body.language,
            template_name=body.template_name,
            is_sent=True,
            sent_at=now,
            send_method="smtp",
            progress="sent",
        )
        db.add(letter)

    await db.flush()
    await db.refresh(letter)

    # 4. Advance employee CRM progress
    await _sync_employee_on_sent(db, letter.employee_id, letter.step)

    return await _enrich_letter(db, letter)


@router.post("/generate", response_model=str)
async def generate_letter(
    body: DevLetterGenerate,
    db: AsyncSession = Depends(get_db),
):
    """Generate a development letter using AI.

    Returns the generated text content.
    """
    company_name = body.company_name
    company_industry = body.company_industry
    employee_name = body.employee_name
    employee_position = body.employee_position

    employee_dict = None
    company_dict = None
    sender_dict = None

    # Load sender profile
    if body.sender_profile_id:
        sender = await db.get(SenderProfile, body.sender_profile_id)
        if sender:
            sender_dict = {
                "company_name": sender.company_name,
                "products": sender.products,
                "website": sender.website,
                "country": sender.country,
                "industry": sender.industry,
                "introduction": sender.introduction,
                "contact_person": sender.contact_person,
                "phone": sender.phone,
                "email": sender.email,
                "address": sender.address,
            }

    if body.company_id:
        company = await db.get(Company, body.company_id)
        if company:
            company_name = company_name or company.name
            company_industry = company_industry or company.industry
            products = await load_company_products(db, [company.id])
            company_dict = {
                "name": company.name,
                "website": company.website,
                "industry": company.industry,
                "country": company.country,
                "countries": company.countries,
                "region": company.region,
                "open_email": company.open_email,
                "phone": company.phone,
                "domain": company.domain,
                "products": format_products_for_letter(products.get(company.id, [])),
            }

    if body.employee_id:
        employee = await db.get(Employee, body.employee_id)
        if employee:
            employee_name = employee_name or employee.full_name
            employee_position = employee_position or employee.position
            employee_dict = {
                "full_name": employee.full_name,
                "first_name": employee.first_name,
                "last_name": employee.last_name,
                "position": employee.position,
                "department": employee.department,
                "phone": employee.phone,
                "personal_email": employee.personal_email,
                "whatsapp": employee.whatsapp,
                "linkedin": employee.linkedin,
            }

    try:
        if body.template_content:
            content = await generate_letter_from_template(
                template_content=body.template_content,
                employee=employee_dict,
                company=company_dict,
                sender=sender_dict,
                custom_prompt=body.custom_prompt,
                language=body.language or "en",
            )
            return content

        content = await generate_dev_letter(
            company_name=company_name,
            company_industry=company_industry,
            employee_name=employee_name,
            employee_position=employee_position,
            language=body.language,
            custom_prompt=body.custom_prompt,
        )
        return content
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        logger.error(f"Letter generation failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"生成失败: {type(e).__name__}: {e}")


@router.post("/preview")
async def preview_letter(
    body: DevLetterGenerate,
    db: AsyncSession = Depends(get_db),
):
    """Preview a template with data wildcards replaced (no AI call)."""
    if not body.template_content:
        return {"segments": []}

    employee_dict = None
    company_dict = None
    sender_dict = None

    if body.sender_profile_id:
        sender = await db.get(SenderProfile, body.sender_profile_id)
        if sender:
            sender_dict = {
                "company_name": sender.company_name,
                "products": sender.products,
                "website": sender.website,
                "country": sender.country,
                "industry": sender.industry,
                "introduction": sender.introduction,
                "contact_person": sender.contact_person,
                "phone": sender.phone,
                "email": sender.email,
                "address": sender.address,
            }

    if body.company_id:
        company = await db.get(Company, body.company_id)
        if company:
            products = await load_company_products(db, [company.id])
            company_dict = {
                "name": company.name,
                "website": company.website,
                "industry": company.industry,
                "country": company.country,
                "countries": company.countries,
                "region": company.region,
                "open_email": company.open_email,
                "phone": company.phone,
                "domain": company.domain,
                "products": format_products_for_letter(products.get(company.id, [])),
            }

    if body.employee_id:
        employee = await db.get(Employee, body.employee_id)
        if employee:
            employee_dict = {
                "full_name": employee.full_name,
                "first_name": employee.first_name,
                "last_name": employee.last_name,
                "position": employee.position,
                "department": employee.department,
                "phone": employee.phone,
                "personal_email": employee.personal_email,
                "whatsapp": employee.whatsapp,
                "linkedin": employee.linkedin,
            }

    data_map = build_data_map(employee_dict, company_dict, sender_dict)
    segments = render_preview(body.template_content, data_map)
    return {"segments": segments}


@router.post("/generate-and-save", response_model=DevLetterRead)
async def generate_and_save_letter(
    body: DevLetterGenerate,
    db: AsyncSession = Depends(get_db),
):
    """Generate a development letter and save it as a draft to the database."""
    try:
        content = await generate_letter(body, db)
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        logger.error(f"Letter generation failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"生成失败: {type(e).__name__}: {e}")

    step = getattr(body, "step", None)
    active_model = (
        settings.anthropic_model if settings.ai_provider == "anthropic" else settings.openai_model
    )

    letter = DevLetter(
        employee_id=body.employee_id,
        company_id=body.company_id,
        content=content,
        step=step,
        language=body.language,
        template_name=body.template_name,
        ai_model=f"{settings.ai_provider}:{active_model}"[:50],
        ai_prompt=body.custom_prompt,
    )
    db.add(letter)
    await db.flush()
    await db.refresh(letter)

    if body.employee_id:
        emp = await db.get(Employee, body.employee_id)
        if emp:
            if step and step > (emp.letter_step or 0):
                emp.letter_step = step
            if emp.contact_status == "new":
                emp.contact_status = "contacting"

    return await _enrich_letter(db, letter)


@router.get("/list", response_model=list[DevLetterRead])
async def list_dev_letters(
    employee_id: Optional[int] = None,
    company_id: Optional[int] = None,
    is_sent: Optional[bool] = None,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
):
    """List development letters, optionally filtered by employee, company, or sent/draft status."""
    query = select(DevLetter)
    if employee_id:
        query = query.where(DevLetter.employee_id == employee_id)
    if company_id:
        query = query.where(DevLetter.company_id == company_id)
    if is_sent is not None:
        query = query.where(DevLetter.is_sent.is_(is_sent))
    query = query.order_by(DevLetter.updated_at.desc(), DevLetter.created_at.desc()).limit(min(limit, 500))

    result = await db.execute(query)
    letters = result.scalars().all()

    emp_ids = {l.employee_id for l in letters if l.employee_id}
    comp_ids = {l.company_id for l in letters if l.company_id}

    emp_map: dict[int, str] = {}
    if emp_ids:
        res = await db.execute(select(Employee.id, Employee.full_name).where(Employee.id.in_(emp_ids)))
        emp_map = {row[0]: row[1] for row in res.all()}

    comp_map: dict[int, str] = {}
    if comp_ids:
        res = await db.execute(select(Company.id, Company.name).where(Company.id.in_(comp_ids)))
        comp_map = {row[0]: row[1] for row in res.all()}

    items = []
    for letter in letters:
        data = DevLetterRead.model_validate(letter)
        if letter.employee_id:
            data.employee_name = emp_map.get(letter.employee_id)
        if letter.company_id:
            data.company_name = comp_map.get(letter.company_id)
        items.append(data)

    return items


@router.post("/", response_model=DevLetterRead, status_code=201)
async def create_dev_letter(body: DevLetterCreate, db: AsyncSession = Depends(get_db)):
    """Manually create a development letter (supports draft or immediately marked as sent)."""
    logger.info(
        "create_dev_letter: employee_id=%s company_id=%s is_sent=%s step=%s subject_len=%s content_len=%s",
        body.employee_id, body.company_id, body.is_sent, body.step,
        len(body.subject or ""), len(body.content or ""),
    )
    payload = body.model_dump()
    is_sent = payload.get("is_sent", False)
    if is_sent:
        payload["sent_at"] = datetime.utcnow()
        payload["progress"] = "sent"
    letter = DevLetter(**payload)
    db.add(letter)
    await db.flush()
    await db.refresh(letter)

    if is_sent:
        await _sync_employee_on_sent(db, letter.employee_id, letter.step)
    elif letter.employee_id and letter.step:
        emp = await db.get(Employee, letter.employee_id)
        if emp and letter.step > (emp.letter_step or 0):
            emp.letter_step = letter.step

    return await _enrich_letter(db, letter)


@router.put("/{letter_id}", response_model=DevLetterRead)
async def update_dev_letter(
    letter_id: int,
    body: DevLetterUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Update a development letter (including marking as sent)."""
    letter = await db.get(DevLetter, letter_id)
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")

    was_sent = letter.is_sent
    update_data = body.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(letter, field, value)

    if body.is_sent and not was_sent:
        if not letter.sent_at:
            letter.sent_at = datetime.utcnow()
        if not body.send_method:
            letter.send_method = "manual"
        if letter.progress == "draft":
            letter.progress = "sent"
        await _sync_employee_on_sent(db, letter.employee_id, letter.step)

    await db.flush()
    await db.refresh(letter)
    return await _enrich_letter(db, letter)


@router.delete("/{letter_id}", status_code=204)
async def delete_dev_letter(letter_id: int, db: AsyncSession = Depends(get_db)):
    """Delete a development letter."""
    letter = await db.get(DevLetter, letter_id)
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    await db.delete(letter)
