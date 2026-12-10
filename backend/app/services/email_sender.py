"""Compliant SMTP email sending, deliverability check, and anti-spam guardrails.

Protects the user's mailbox reputation by enforcing:
1. Daily & hourly sending quotas + minimum inter-message interval (DB-backed)
2. Per-recipient cooldown to prevent accidental duplicate/spammy sends
3. Pre-flight content & spam-risk analysis (trigger words, links, shorteners,
   unreplaced wildcards, formatting, opt-out compliance)
4. Standard multipart/alternative (plain text + clean inline-styled HTML)
   with RFC 5322 headers & domain-aligned Message-ID
5. Sender domain DNS health check (MX / SPF / DMARC) via dnspython
"""

import asyncio
import html as html_lib
import logging
import re
from datetime import datetime, timedelta
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr, formatdate, make_msgid
from typing import Optional

import aiosmtplib
import dns.resolver
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.dev_letter import DevLetter

logger = logging.getLogger(__name__)

# Basic email format regex
_EMAIL_RE = re.compile(r"^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$")

# Unreplaced template wildcard detection
_WILDCARD_RE = re.compile(r"\{(?:AI:[^}]+|[A-Za-z][A-Za-z0-9_]*)\}")

# URL & shortener detection
_URL_RE = re.compile(r"https?://[^\s<>\"']+", re.IGNORECASE)
_SHORTENER_DOMAINS = (
    "bit.ly", "tinyurl.com", "goo.gl", "t.co", "ow.ly", "is.gd",
    "buff.ly", "rebrand.ly", "shorturl.at", "t.cn", "dwz.cn",
)

# Common high-risk spam trigger phrases (B2B cold email context)
_SPAM_PHRASES_EN = (
    "100% free", "act now", "apply now", "buy direct", "buy now",
    "call now", "click here", "click below", "dear friend", "double your",
    "earn money", "extra income", "fast cash", "free gift", "free money",
    "free quote", "free trial", "get paid", "guaranteed", "incredible deal",
    "limited time", "lowest price", "make money", "million dollars",
    "no credit check", "no obligation", "no strings attached", "once in a lifetime",
    "order now", "risk-free", "risk free", "special promotion", "this isn't spam",
    "this is not spam", "urgent", "winner", "you have been selected",
)
_SPAM_PHRASES_ZH = (
    "免费领取", "限时抢购", "百分百", "全网最低", "暴利", "点击领取",
    "立即抢购", "错过再等一年", "绝对有效", "无条件退款", "加微信领",
)

# Dangerous HTML tags/attributes to strip
_SCRIPT_STYLE_RE = re.compile(r"<(script|style|iframe|object|embed|form)[^>]*>.*?</\1>", re.IGNORECASE | re.DOTALL)
_EVENT_ATTR_RE = re.compile(r"\s+on[a-z]+\s*=\s*(?:\"[^\"]*\"|'[^']*'|[^\s>]+)", re.IGNORECASE)
_JS_HREF_RE = re.compile(r"(href|src)\s*=\s*([\"'])\s*javascript:[^\"']*\2", re.IGNORECASE)


def is_valid_email(addr: str) -> bool:
    return bool(addr and _EMAIL_RE.match(addr.strip()))


def parse_email_list(raw: Optional[str]) -> list[str]:
    """Parse comma/semicolon separated email string into validated list."""
    if not raw:
        return []
    parts = re.split(r"[,;]+", raw)
    result = []
    for p in parts:
        cleaned = p.strip()
        if cleaned:
            result.append(cleaned)
    return result


def sanitize_html(raw_html: str) -> str:
    """Strip unsafe tags and inline event handlers while keeping clean formatting."""
    cleaned = _SCRIPT_STYLE_RE.sub("", raw_html)
    cleaned = _EVENT_ATTR_RE.sub("", cleaned)
    cleaned = _JS_HREF_RE.sub(r'\1="#"', cleaned)
    return cleaned


def plain_text_to_html_fragment(text: str) -> str:
    """Convert plain text paragraphs into clean email HTML paragraphs."""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        return ""
    paragraphs = re.split(r"\n{2,}", normalized)
    html_parts = []
    for para in paragraphs:
        escaped = html_lib.escape(para).replace("\n", "<br>")
        # Auto-link bare http(s) URLs cleanly
        escaped = _URL_RE.sub(
            lambda m: f'<a href="{m.group(0)}" style="color:#2563eb;text-decoration:underline;">{m.group(0)}</a>',
            escaped,
        )
        html_parts.append(f'<p style="margin:0 0 12px 0;">{escaped}</p>')
    return "\n".join(html_parts)


def html_to_plain_text(raw_html: str) -> str:
    """Derive clean plain-text version from HTML for multipart/alternative."""
    text = sanitize_html(raw_html)
    text = re.sub(r"<\s*br\s*/?>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"</\s*(p|div|li|tr|h[1-6]|blockquote)\s*>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<\s*li[^>]*>", "• ", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = html_lib.unescape(text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def build_email_bodies(
    content: str,
    body_html: Optional[str] = None,
    append_opt_out: Optional[bool] = None,
) -> tuple[str, str]:
    """Build synchronized (plain_text, full_html) email bodies.

    Uses a clean, natural business-email layout (identical to Gmail/Outlook)
    rather than heavy marketing templates that trigger spam filters.
    """
    use_opt_out = settings.smtp_append_opt_out if append_opt_out is None else append_opt_out
    opt_out_text = (settings.smtp_opt_out_text or "").strip()

    if body_html and body_html.strip():
        inner_html = sanitize_html(body_html.strip())
        plain_text = content.strip() if content and content.strip() else html_to_plain_text(inner_html)
    else:
        plain_text = content.strip()
        inner_html = plain_text_to_html_fragment(plain_text)

    opt_out_html = ""
    if use_opt_out and opt_out_text:
        if opt_out_text.lower() not in plain_text.lower():
            plain_text = f"{plain_text}\n\n--\n{opt_out_text}"
        if opt_out_text.lower() not in inner_html.lower():
            opt_out_html = (
                '<div style="margin-top:24px;padding-top:12px;'
                'border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5;">'
                f"{html_lib.escape(opt_out_text)}"
                "</div>"
            )

    full_html = (
        '<!DOCTYPE html>'
        '<html><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1.0">'
        '</head>'
        '<body style="margin:0;padding:0;background-color:#ffffff;">'
        '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,'
        'Helvetica,Arial,sans-serif;font-size:14px;line-height:1.65;color:#1f2937;'
        'max-width:680px;word-wrap:break-word;">'
        f"{inner_html}"
        f"{opt_out_html}"
        "</div>"
        "</body></html>"
    )
    return plain_text, full_html


async def get_send_quota_status(db: AsyncSession) -> dict:
    """Compute current SMTP sending quota and rate-limit status from DB."""
    now = datetime.utcnow()
    day_start = now - timedelta(hours=24)
    hour_start = now - timedelta(hours=1)

    sent_today_res = await db.execute(
        select(func.count(DevLetter.id)).where(
            DevLetter.is_sent.is_(True),
            DevLetter.send_method == "smtp",
            DevLetter.sent_at >= day_start,
        )
    )
    sent_today = sent_today_res.scalar() or 0

    sent_hour_res = await db.execute(
        select(func.count(DevLetter.id)).where(
            DevLetter.is_sent.is_(True),
            DevLetter.send_method == "smtp",
            DevLetter.sent_at >= hour_start,
        )
    )
    sent_last_hour = sent_hour_res.scalar() or 0

    last_sent_res = await db.execute(
        select(func.max(DevLetter.sent_at)).where(
            DevLetter.is_sent.is_(True),
            DevLetter.send_method == "smtp",
        )
    )
    last_sent_at: Optional[datetime] = last_sent_res.scalar()

    wait_seconds = 0
    if last_sent_at:
        elapsed = (now - last_sent_at).total_seconds()
        if elapsed < settings.smtp_min_interval_seconds:
            wait_seconds = int(settings.smtp_min_interval_seconds - elapsed) + 1

    smtp_configured = bool(settings.smtp_host and settings.smtp_user and settings.smtp_password)
    can_send_now = True
    block_reason = None

    if not smtp_configured:
        can_send_now = False
        block_reason = "SMTP 未配置完整，请先在「设置 → 邮箱发件(SMTP)」中填写服务器、账号和授权码"
    elif sent_today >= settings.smtp_daily_limit:
        can_send_now = False
        block_reason = f"已达到 24 小时发送上限（{sent_today}/{settings.smtp_daily_limit}），为保护邮箱信誉已暂停发送"
    elif sent_last_hour >= settings.smtp_hourly_limit:
        can_send_now = False
        block_reason = f"已达到每小时发送上限（{sent_last_hour}/{settings.smtp_hourly_limit}），请稍后再试"
    elif wait_seconds > 0:
        can_send_now = False
        block_reason = f"触发最小发信间隔保护，请等待 {wait_seconds} 秒后再发送"

    return {
        "smtp_configured": smtp_configured,
        "smtp_user": settings.smtp_user or "",
        "sent_today": sent_today,
        "daily_limit": settings.smtp_daily_limit,
        "sent_last_hour": sent_last_hour,
        "hourly_limit": settings.smtp_hourly_limit,
        "min_interval_seconds": settings.smtp_min_interval_seconds,
        "wait_seconds": wait_seconds,
        "recipient_cooldown_hours": settings.smtp_recipient_cooldown_hours,
        "can_send_now": can_send_now,
        "block_reason": block_reason,
    }


async def check_recipient_cooldown(db: AsyncSession, to_email: str) -> int:
    """Return remaining cooldown seconds if this recipient was emailed recently."""
    if not to_email or settings.smtp_recipient_cooldown_hours <= 0:
        return 0
    cutoff = datetime.utcnow() - timedelta(hours=settings.smtp_recipient_cooldown_hours)
    res = await db.execute(
        select(func.max(DevLetter.sent_at)).where(
            DevLetter.is_sent.is_(True),
            func.lower(DevLetter.recipient_email) == to_email.strip().lower(),
            DevLetter.sent_at >= cutoff,
        )
    )
    last_sent: Optional[datetime] = res.scalar()
    if not last_sent:
        return 0
    next_allowed = last_sent + timedelta(hours=settings.smtp_recipient_cooldown_hours)
    remaining = int((next_allowed - datetime.utcnow()).total_seconds())
    return max(0, remaining)


async def check_company_cooldown(
    db: AsyncSession,
    company_id: Optional[int],
    exclude_employee_id: Optional[int] = None,
) -> Optional[dict]:
    """Check if another contact at the same company was emailed within smtp_company_cooldown_days."""
    if not company_id or settings.smtp_company_cooldown_days <= 0:
        return None
    from app.models.employee import Employee
    cutoff = datetime.utcnow() - timedelta(days=settings.smtp_company_cooldown_days)
    query = (
        select(DevLetter)
        .where(
            DevLetter.company_id == company_id,
            DevLetter.is_sent.is_(True),
            DevLetter.sent_at >= cutoff,
        )
        .order_by(DevLetter.sent_at.desc())
        .limit(1)
    )
    if exclude_employee_id:
        query = query.where(DevLetter.employee_id != exclude_employee_id)
    res = await db.execute(query)
    recent = res.scalar_one_or_none()
    if not recent or not recent.sent_at:
        return None
    emp_name = None
    if recent.employee_id:
        emp = await db.get(Employee, recent.employee_id)
        if emp:
            emp_name = emp.full_name
    next_safe = recent.sent_at + timedelta(days=settings.smtp_company_cooldown_days)
    days_left = max(1, int((next_safe - datetime.utcnow()).total_seconds() // 86400) + 1)
    return {
        "last_sent_at": recent.sent_at,
        "last_employee_name": emp_name,
        "next_safe_date": next_safe,
        "days_remaining": days_left,
    }


async def analyze_deliverability(
    subject: str,
    content: str,
    body_html: Optional[str],
    to_email: Optional[str],
    append_opt_out: Optional[bool],
    db: AsyncSession,
    company_id: Optional[int] = None,
    employee_id: Optional[int] = None,
) -> dict:
    """Run pre-flight spam-risk, compliance, and quota checks."""
    issues: list[dict] = []
    score = 100

    plain = content.strip() if content else (html_to_plain_text(body_html) if body_html else "")
    subj = (subject or "").strip()
    combined_lower = f"{subj}\n{plain}".lower()

    # 1. Subject checks
    if not subj:
        issues.append({
            "level": "error",
            "code": "missing_subject",
            "message": "邮件主题为空",
            "suggestion": "请填写简洁、具体的业务主题（建议 30–65 字符），空主题极易被拦截。",
        })
        score -= 25
    else:
        if len(subj) > 78:
            issues.append({
                "level": "warning",
                "code": "subject_too_long",
                "message": f"主题偏长（{len(subj)} 字符）",
                "suggestion": "建议控制在 65 字符以内，避免在收件箱被截断。",
            })
            score -= 6
        alpha_chars = [c for c in subj if c.isalpha()]
        if len(alpha_chars) >= 6 and sum(1 for c in alpha_chars if c.isupper()) / len(alpha_chars) > 0.6:
            issues.append({
                "level": "warning",
                "code": "subject_all_caps",
                "message": "主题包含过多大写字母",
                "suggestion": "改为自然句首大写，全大写主题是典型垃圾邮件特征。",
            })
            score -= 12
        if subj.count("!") >= 2:
            issues.append({
                "level": "warning",
                "code": "subject_exclamation",
                "message": "主题包含多个感叹号",
                "suggestion": "B2B 开发信主题尽量不使用感叹号。",
            })
            score -= 10

    # 2. Unreplaced template wildcards (critical safeguard!)
    raw_combined = f"{subj}\n{plain}"
    wildcards = _WILDCARD_RE.findall(raw_combined)
    if wildcards:
        unique_wc = ", ".join(dict.fromkeys(wildcards[:5]))
        issues.append({
            "level": "error",
            "code": "unreplaced_wildcards",
            "message": f"检测到未替换的模板占位符：{unique_wc}",
            "suggestion": "发送前请替换或删除所有 {字段} / {AI:...} 占位符。",
        })
        score -= 30

    # 3. Body length checks
    if len(plain) < 30:
        issues.append({
            "level": "warning",
            "code": "body_too_short",
            "message": "正文过短（不足 30 字符）",
            "suggestion": "过短的正文容易被误判为探测/垃圾邮件，建议补充具体合作背景。",
        })
        score -= 10
    elif len(plain) > 2500:
        issues.append({
            "level": "info",
            "code": "body_too_long",
            "message": f"正文偏长（{len(plain)} 字符）",
            "suggestion": "首封冷开发信建议精简在 100–250 词，提升回复率。",
        })
        score -= 4

    # 4. Spam trigger phrases
    matched_phrases = [p for p in _SPAM_PHRASES_EN if p in combined_lower]
    matched_phrases += [p for p in _SPAM_PHRASES_ZH if p in raw_combined]
    if matched_phrases:
        shown = ", ".join(matched_phrases[:5])
        penalty = min(30, 10 * len(matched_phrases))
        issues.append({
            "level": "warning",
            "code": "spam_words",
            "message": f"包含易触发垃圾过滤的营销词：{shown}",
            "suggestion": "建议改为平实客观的 B2B 商务表达，避免促销口吻。",
        })
        score -= penalty

    # 5. Links & URL shorteners
    urls = _URL_RE.findall(raw_combined + " " + (body_html or ""))
    unique_urls = list(dict.fromkeys(urls))
    if len(unique_urls) > 2:
        issues.append({
            "level": "warning",
            "code": "too_many_links",
            "message": f"正文中链接过多（{len(unique_urls)} 个）",
            "suggestion": "冷开发信建议最多保留 1–2 个官网链接，过多链接会显著降低进箱率。",
        })
        score -= 12
    short_hits = [u for u in unique_urls if any(d in u.lower() for d in _SHORTENER_DOMAINS)]
    if short_hits:
        issues.append({
            "level": "warning",
            "code": "url_shortener",
            "message": "检测到短链接域名（如 bit.ly / tinyurl）",
            "suggestion": "请替换为完整企业官网链接，短链接极易被直接判为垃圾/钓鱼邮件。",
        })
        score -= 18

    # 6. Exclamation density in body
    if plain.count("!") >= 4:
        issues.append({
            "level": "warning",
            "code": "excessive_exclamation",
            "message": f"正文感叹号偏多（{plain.count('!')} 个）",
            "suggestion": "保持克制专业语气，减少感叹号。",
        })
        score -= 8

    # 7. Opt-out / compliance check
    use_opt_out = settings.smtp_append_opt_out if append_opt_out is None else append_opt_out
    has_opt_out = use_opt_out or any(
        kw in combined_lower for kw in ("unsubscribe", "opt out", "opt-out", "stop receiving", "退订", "不再接收")
    )
    if not has_opt_out:
        issues.append({
            "level": "info",
            "code": "no_opt_out",
            "message": "未包含礼貌的拒收/退订说明",
            "suggestion": "建议开启「自动附加合规退订提示」，符合 CAN-SPAM / GDPR 规范并降低被用户点“举报垃圾邮件”的概率。",
        })
        score -= 6

    # 8. Quota & recipient cooldown
    quota = await get_send_quota_status(db)
    cooldown_sec = await check_recipient_cooldown(db, to_email) if to_email else 0
    if cooldown_sec > 0:
        hours_left = round(cooldown_sec / 3600, 1)
        issues.append({
            "level": "error",
            "code": "recipient_cooldown",
            "message": f"该收件人在最近 {settings.smtp_recipient_cooldown_hours} 小时内已发送过邮件（剩余冷却约 {hours_left} 小时）",
            "suggestion": "为避免重复打扰导致投诉，请等待冷却期结束或手动跟进。",
        })
        score -= 20

    # 9. Same-company cooldown warning (multi-contact stagger protection)
    comp_cd = await check_company_cooldown(db, company_id, exclude_employee_id=employee_id)
    if comp_cd:
        who = comp_cd["last_employee_name"] or "其他联系人"
        issues.append({
            "level": "warning",
            "code": "company_cooldown",
            "message": f"同企业同事「{who}」在最近 {settings.smtp_company_cooldown_days} 天内刚被联系过（建议约 {comp_cd['days_remaining']} 天后再发）",
            "suggestion": "建议先加入「外联队列」错峰排期发送，避免同一家公司短时间内收到多封开发信。",
        })
        score -= 10

    score = max(0, min(100, score))
    risk_level = "low" if score >= 80 else ("medium" if score >= 55 else "high")
    has_blocking_error = any(i["level"] == "error" for i in issues)
    can_send = (not has_blocking_error) and quota["can_send_now"] and cooldown_sec == 0

    return {
        "score": score,
        "risk_level": risk_level,
        "can_send": can_send,
        "issues": issues,
        "quota": quota,
        "recipient_cooldown_seconds": cooldown_sec,
    }


def _check_domain_dns_sync(domain: str) -> dict:
    """Synchronous DNS lookup for MX, SPF, and DMARC records."""
    resolver = dns.resolver.Resolver()
    resolver.lifetime = 5.0
    resolver.timeout = 3.0

    mx_ok = False
    mx_records: list[str] = []
    spf_ok = False
    spf_record = ""
    dmarc_ok = False
    dmarc_record = ""

    try:
        answers = resolver.resolve(domain, "MX")
        mx_records = [str(r.exchange).rstrip(".") for r in answers]
        mx_ok = len(mx_records) > 0
    except Exception:
        pass

    try:
        answers = resolver.resolve(domain, "TXT")
        for r in answers:
            txt = "".join(s.decode("utf-8", errors="ignore") if isinstance(s, bytes) else str(s) for s in r.strings)
            if txt.lower().startswith("v=spf1"):
                spf_ok = True
                spf_record = txt
                break
    except Exception:
        pass

    try:
        answers = resolver.resolve(f"_dmarc.{domain}", "TXT")
        for r in answers:
            txt = "".join(s.decode("utf-8", errors="ignore") if isinstance(s, bytes) else str(s) for s in r.strings)
            if txt.lower().startswith("v=dmarc1"):
                dmarc_ok = True
                dmarc_record = txt
                break
    except Exception:
        pass

    recommendations = []
    if not spf_ok:
        recommendations.append(f"域名 {domain} 未检测到 SPF (v=spf1) 记录，强烈建议在域名 DNS 中配置以防被判垃圾邮件。")
    if not dmarc_ok:
        recommendations.append(f"域名 {domain} 未检测到 DMARC (_dmarc.{domain}) 记录，建议至少添加 v=DMARC1; p=none; 提升域名信誉。")
    if spf_ok and dmarc_ok:
        recommendations.append("发件域名 MX / SPF / DMARC 基础认证齐全，请确保邮箱服务商后台也已开启 DKIM 签名。")

    return {
        "domain": domain,
        "mx_ok": mx_ok,
        "mx_records": mx_records[:5],
        "spf_ok": spf_ok,
        "spf_record": spf_record,
        "dmarc_ok": dmarc_ok,
        "dmarc_record": dmarc_record,
        "recommendations": recommendations,
    }


async def check_sender_domain_dns(sender_email: Optional[str] = None) -> dict:
    """Check MX / SPF / DMARC DNS readiness for the configured SMTP sender domain."""
    email_addr = (sender_email or settings.smtp_user or "").strip()
    if "@" not in email_addr:
        return {
            "domain": "",
            "mx_ok": False,
            "mx_records": [],
            "spf_ok": False,
            "spf_record": "",
            "dmarc_ok": False,
            "dmarc_record": "",
            "recommendations": ["请先配置完整的发件人邮箱地址（SMTP 用户名）后再进行域名体检。"],
        }
    domain = email_addr.split("@", 1)[1].lower()
    return await asyncio.to_thread(_check_domain_dns_sync, domain)


def _build_smtp_client() -> aiosmtplib.SMTP:
    """Create configured aiosmtplib client supporting SSL (465) and STARTTLS (587)."""
    port = int(settings.smtp_port or 587)
    use_implicit_tls = port == 465
    use_starttls = (not use_implicit_tls) and bool(settings.smtp_use_tls)
    return aiosmtplib.SMTP(
        hostname=settings.smtp_host,
        port=port,
        use_tls=use_implicit_tls,
        start_tls=use_starttls,
        timeout=20,
    )


async def test_smtp_connection(send_test_email: bool = False) -> dict:
    """Verify SMTP connectivity, TLS handshake, authentication, and optional self-test email."""
    if not settings.smtp_host or not settings.smtp_user or not settings.smtp_password:
        return {"success": False, "error": "请先完整填写 SMTP 服务器、发件账号和密码/授权码"}

    try:
        smtp = _build_smtp_client()
        await smtp.connect()
        try:
            await smtp.login(settings.smtp_user, settings.smtp_password)
            if send_test_email and is_valid_email(settings.smtp_user):
                msg = MIMEMultipart("alternative")
                domain = settings.smtp_user.split("@", 1)[1]
                msg["From"] = formataddr((settings.smtp_from_name or "ForeignTrade Assistant", settings.smtp_user))
                msg["To"] = settings.smtp_user
                msg["Subject"] = "SMTP Connection Test - ForeignTrade Assistant"
                msg["Date"] = formatdate(localtime=True)
                msg["Message-ID"] = make_msgid(domain=domain)
                plain, full_html = build_email_bodies(
                    "This is a test email from ForeignTrade Assistant.\n\nYour SMTP configuration is working properly.",
                    append_opt_out=False,
                )
                msg.attach(MIMEText(plain, "plain", "utf-8"))
                msg.attach(MIMEText(full_html, "html", "utf-8"))
                await smtp.send_message(msg)
        finally:
            try:
                await smtp.quit()
            except Exception:
                pass

        return {
            "success": True,
            "message": "SMTP 连接与登录验证成功" + ("，测试邮件已发送至发件邮箱" if send_test_email else ""),
        }
    except aiosmtplib.SMTPAuthenticationError as e:
        return {"success": False, "error": f"SMTP 认证失败（请检查账号及专用授权码/应用密码）：{e}"}
    except aiosmtplib.SMTPConnectError as e:
        return {"success": False, "error": f"无法连接 SMTP 服务器 {settings.smtp_host}:{settings.smtp_port}：{e}"}
    except Exception as e:
        return {"success": False, "error": f"SMTP 测试失败：{type(e).__name__}: {e}"}


async def send_email_smtp(
    to_email: str,
    subject: str,
    content: str,
    body_html: Optional[str] = None,
    cc: Optional[str] = None,
    bcc: Optional[str] = None,
    reply_to: Optional[str] = None,
    from_name: Optional[str] = None,
    append_opt_out: Optional[bool] = None,
) -> tuple[str, str, str]:
    """Send a compliant multipart/alternative email via configured SMTP.

    Returns (message_id, final_plain_text, final_html).
    """
    if not settings.smtp_host or not settings.smtp_user or not settings.smtp_password:
        raise ValueError("SMTP 未配置完整，请先在「设置 → 邮箱发件(SMTP)」中完成配置")

    to_addr = to_email.strip()
    if not is_valid_email(to_addr):
        raise ValueError(f"收件人邮箱格式无效：{to_addr}")

    cc_list = parse_email_list(cc)
    bcc_list = parse_email_list(bcc)
    for addr in cc_list + bcc_list:
        if not is_valid_email(addr):
            raise ValueError(f"抄送/密送邮箱格式无效：{addr}")

    sender_email = settings.smtp_user.strip()
    sender_domain = sender_email.split("@", 1)[1] if "@" in sender_email else "localhost"
    display_name = (from_name or settings.smtp_from_name or "").strip()

    plain_text, full_html = build_email_bodies(
        content=content,
        body_html=body_html,
        append_opt_out=append_opt_out,
    )

    msg = MIMEMultipart("alternative")
    msg["From"] = formataddr((display_name, sender_email)) if display_name else sender_email
    msg["To"] = to_addr
    if cc_list:
        msg["Cc"] = ", ".join(cc_list)
    effective_reply_to = (reply_to or settings.smtp_reply_to or "").strip()
    if effective_reply_to and is_valid_email(effective_reply_to):
        msg["Reply-To"] = effective_reply_to
    msg["Subject"] = subject.strip()
    msg["Date"] = formatdate(localtime=True)
    message_id = make_msgid(domain=sender_domain)
    msg["Message-ID"] = message_id

    # Attach plain text first, then HTML (RFC 2046 recommendation)
    msg.attach(MIMEText(plain_text, "plain", "utf-8"))
    msg.attach(MIMEText(full_html, "html", "utf-8"))

    all_recipients = [to_addr] + cc_list + bcc_list

    smtp = _build_smtp_client()
    await smtp.connect()
    try:
        await smtp.login(sender_email, settings.smtp_password)
        await smtp.send_message(msg, sender=sender_email, recipients=all_recipients)
    finally:
        try:
            await smtp.quit()
        except Exception:
            pass

    logger.info(f"SMTP email sent to {to_addr} (Message-ID: {message_id})")
    return message_id, plain_text, full_html
