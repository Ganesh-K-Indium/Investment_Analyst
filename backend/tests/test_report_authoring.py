"""Report authoring: sanitizer round-trip of editor output, PDF build, image store, email assembly (SMTP mocked)."""
import asyncio
import types
from datetime import datetime
from unittest import mock

import pytest

from app.services import report_assets, report_email
from app.services.html_sanitize import sanitize_report_html
from app.services.report_pdf import build_report_pdf, report_pdf_filename

PNG_1PX = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)


def _report(**kw):
    base = dict(id=7, user_id="1", title="Q3 thesis", company_name="Acme Corp", ticker="ACME",
                content_html="<p>Hello</p>", content_markdown="Hello", created_at=datetime(2026, 11, 30))
    base.update(kw)
    return types.SimpleNamespace(**base)


def test_sanitizer_keeps_editor_formatting():
    html = ('<p>a <mark data-color="#fef08a" style="background-color: #fef08a; color: inherit">hot</mark></p><hr>'
            '<img src="https://x.test/c.png" width="320px" align="left">'
            '<table><colgroup><col></colgroup><tbody><tr><td colspan="2">x</td></tr></tbody></table>')
    out = sanitize_report_html(html)
    assert "<mark" in out and "background-color: #fef08a" in out
    assert "<hr>" in out
    assert 'width="320px"' in out and 'align="left"' in out
    assert 'colspan="2"' in out


def test_sanitizer_still_strips_scripts_and_bad_urls():
    out = sanitize_report_html('<img src="javascript:alert(1)" onerror="x()"><script>x</script><p onclick="y">t</p>')
    assert "javascript" not in out and "onerror" not in out and "<script" not in out and "onclick" not in out


def test_pdf_builds_with_title_highlight_and_local_image(tmp_path, monkeypatch):
    monkeypatch.setattr(report_assets, "images_dir", lambda: tmp_path)
    (tmp_path / ("a" * 32 + ".png")).write_bytes(PNG_1PX)
    html = sanitize_report_html(
        f'<h2>Thesis</h2><p>x <mark style="background-color: #fef08a">y</mark></p><hr>'
        f'<img src="http://localhost:8000/reports/images/{"a" * 32}.png" width="120px">'
    )
    pdf = build_report_pdf(_report(content_html=html), "Jane Analyst")
    assert pdf.startswith(b"%PDF")
    assert report_pdf_filename(_report()) == "Q3_thesis_7.pdf"


def test_pdf_never_fetches_internal_urls():
    with mock.patch("urllib.request.urlretrieve") as fetch:
        build_report_pdf(_report(content_html='<img src="http://169.254.169.254/latest/meta-data">'), "A")
        build_report_pdf(_report(content_html='<img src="http://127.0.0.1:5432/x.png">'), "A")
    fetch.assert_not_called()


def test_image_sniffing_and_name_guard():
    assert report_assets.sniff_ext(PNG_1PX) == "png"
    assert report_assets.sniff_ext(b"<svg onload=alert(1)>") is None
    assert report_assets.local_path_for("../../etc/passwd") is None
    assert report_assets.local_name_from_url("https://api.x/reports/images/abc.png") == "abc.png"


def test_recipient_validation(monkeypatch):
    cfg = types.SimpleNamespace(report_email_allowed_domains="firm.com", report_email_max_recipients=2, smtp_host="smtp.x")
    monkeypatch.setattr(report_email, "get_settings", lambda: cfg)
    assert report_email.validate_recipients(["a@firm.com"], ["b@firm.com"]) == ["a@firm.com", "b@firm.com"]
    with pytest.raises(ValueError, match="only be sent to"):
        report_email.validate_recipients(["a@gmail.com"], [])
    with pytest.raises(ValueError, match="not a valid"):
        report_email.validate_recipients(["a@firm.com\r\nBcc: x@evil.com"], [])
    with pytest.raises(ValueError, match="At most 2"):
        report_email.validate_recipients(["a@firm.com", "b@firm.com"], ["c@firm.com"])
    with pytest.raises(ValueError, match="at least one"):
        report_email.validate_recipients([], ["a@firm.com"])


def test_send_report_builds_message_and_logs(monkeypatch):
    asyncio.run(_send_report_case(monkeypatch))


async def _send_report_case(monkeypatch):
    cfg = types.SimpleNamespace(smtp_host="smtp.x", smtp_port=587, smtp_username="u", smtp_password="p",
                                smtp_from="Research <research@firm.com>", smtp_security="starttls",
                                report_email_allowed_domains="", report_email_max_recipients=20)
    monkeypatch.setattr(report_email, "get_settings", lambda: cfg)
    sent = {}
    monkeypatch.setattr(report_email, "_send_sync", lambda msg: sent.setdefault("msg", msg))

    db = mock.AsyncMock()
    db.add = mock.Mock()
    log = await report_email.send_report(
        db, _report(), sender_user_id="1", sender_name="Jane Analyst", sender_email="jane@firm.com",
        to=["pm@fund.com"], cc=[], subject="Acme\r\nBcc: x@evil.com", message="FYI", attach_pdf=True,
    )
    msg = sent["msg"]
    assert log.status == "sent"
    assert "\n" not in msg["Subject"] and "Bcc" not in msg.keys()
    assert msg["Reply-To"].endswith("<jane@firm.com>")
    assert "Jane Analyst via Research" in msg["From"]
    names = [p.get_filename() for p in msg.iter_attachments()]
    assert names == ["Q3_thesis_7.pdf"]
    html = msg.get_body(("html",)).get_content()
    assert "FYI" in html and "Q3 thesis" in html
