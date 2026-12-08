"""Unit tests for compliant SMTP email sender and anti-spam deliverability checks."""

import pytest

from app.services.email_sender import (
    analyze_deliverability,
    build_email_bodies,
    html_to_plain_text,
    is_valid_email,
    parse_email_list,
    plain_text_to_html_fragment,
    sanitize_html,
)


def test_email_validation_and_parsing():
    assert is_valid_email("alice@example.com")
    assert not is_valid_email("not-an-email")
    assert parse_email_list("a@b.com, c@d.org; e@f.net") == ["a@b.com", "c@d.org", "e@f.net"]


def test_html_sanitization_and_multipart_bodies():
    dirty = '<p>Hello</p><script>alert(1)</script><a href="javascript:evil()" onclick="x()">link</a>'
    clean = sanitize_html(dirty)
    assert "<script>" not in clean
    assert "onclick" not in clean
    assert "javascript:" not in clean

    plain, full_html = build_email_bodies("Hi Alex,\n\nLet's discuss samples.", append_opt_out=True)
    assert "Hi Alex," in plain
    assert "unsubscribe" in plain.lower()
    assert "<!DOCTYPE html>" in full_html
    assert "font-family:" in full_html
    assert "unsubscribe" in full_html.lower()


def test_plain_text_html_roundtrip():
    frag = plain_text_to_html_fragment("Line 1\nLine 2\n\nSecond paragraph https://example.com")
    assert '<a href="https://example.com"' in frag
    plain = html_to_plain_text(frag)
    assert "Line 1" in plain
    assert "Second paragraph https://example.com" in plain


@pytest.mark.asyncio
async def test_deliverability_spam_check(db_session):
    # Clean B2B email scores high
    res_good = await analyze_deliverability(
        subject="Partnership inquiry for Durst Group AG",
        content="Hi Alex,\n\nI noticed your wide-format textile printing solutions in Germany. We manufacture PVC-free backlit fabrics and would love to send a sample swatch book.\n\nBest regards,\nLisa",
        body_html=None,
        to_email="alex@durst-example.com",
        append_opt_out=True,
        db=db_session,
    )
    assert res_good["score"] >= 85
    assert res_good["risk_level"] == "low"

    # Risky email with unreplaced wildcard, spam phrases, shortener, ALL CAPS
    res_bad = await analyze_deliverability(
        subject="URGENT!! 100% FREE ACT NOW!!!",
        content="Hi {FirstName}, CLICK HERE https://bit.ly/promo GUARANTEED lowest price!!!",
        body_html=None,
        to_email="alex@durst-example.com",
        append_opt_out=False,
        db=db_session,
    )
    codes = {i["code"] for i in res_bad["issues"]}
    assert "unreplaced_wildcards" in codes
    assert "spam_words" in codes
    assert "url_shortener" in codes
    assert res_bad["risk_level"] == "high"
    assert res_bad["can_send"] is False
