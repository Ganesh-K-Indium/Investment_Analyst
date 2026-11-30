"""
Email a report: an HTML body (optional personal note + the report itself) with the PDF attached.

SMTP comes from deployment config (smtp_* settings). With no smtp_host the feature reports itself as off and the UI hides
the Send button. Every attempt, sent or failed, is written to report_email_log.
"""
import asyncio
import html as _html
import re
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, getaddresses, make_msgid, parseaddr
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.database.models import AnalystReport, ReportEmailLog

_EMAIL_RE = re.compile(r"^[^@\s<>,;\"']+@[^@\s<>,;\"']+\.[^@\s<>,;\"']+$")


class EmailNotConfigured(RuntimeError):
    pass


def status() -> Dict[str, Any]:
    cfg = get_settings()
    domains = [d.strip().lower() for d in cfg.report_email_allowed_domains.split(",") if d.strip()]
    return {
        "enabled": bool(cfg.smtp_host),
        "max_recipients": cfg.report_email_max_recipients,
        "allowed_domains": domains,
    }


def validate_recipients(to: List[str], cc: List[str]) -> List[str]:
    """Normalize and check every address; raises ValueError with a message that is safe to show."""
    st = status()
    clean: List[str] = []
    for raw in [*to, *cc]:
        addr = (raw or "").strip()
        if not addr:
            continue
        if not _EMAIL_RE.match(addr):
            raise ValueError(f"\"{addr}\" is not a valid email address")
        domain = addr.rsplit("@", 1)[1].lower()
        if st["allowed_domains"] and domain not in st["allowed_domains"]:
            raise ValueError(f"Reports can only be sent to {', '.join('@' + d for d in st['allowed_domains'])} addresses")
        clean.append(addr)
    if not to or not any((a or "").strip() for a in to):
        raise ValueError("Add at least one recipient")
    if len(set(a.lower() for a in clean)) > st["max_recipients"]:
        raise ValueError(f"At most {st['max_recipients']} recipients per email")
    return clean


def _email_html(report: AnalystReport, author: str, message: Optional[str], include_body: bool) -> str:
    title = _html.escape(report.title or report.company_name)
    sub = _html.escape(report.company_name + (f" ({report.ticker})" if report.ticker else ""))
    note = ""
    if message and message.strip():
        paras = "".join(f"<p style=\"margin:0 0 10px\">{_html.escape(p)}</p>" for p in message.strip().split("\n") if p.strip())
        note = f"<div style=\"margin:0 0 20px;padding:12px 14px;border-left:3px solid #c9ccd1;background:#f6f7f9\">{paras}</div>"
    body = report.content_html if include_body and report.content_html else ""  # already sanitized on save
    attached = "<p style=\"color:#6b7280;font-size:13px\">The full report is attached as a PDF.</p>"
    return f"""<!doctype html><html><body style="margin:0;padding:24px;background:#ffffff">
<div style="max-width:720px;margin:0 auto;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1f2328">
{note}
<h1 style="font-size:22px;margin:0 0 4px">{title}</h1>
<div style="color:#6b7280;font-size:13px;margin:0 0 18px">{sub} · {_html.escape(author)}</div>
<div>{body}</div>
{attached}
</div></body></html>"""


def _plain_text(report: AnalystReport, message: Optional[str]) -> str:
    parts = []
    if message and message.strip():
        parts.append(message.strip())
    parts.append(f"{report.title or report.company_name} — {report.company_name}")
    if report.content_markdown:
        parts.append(report.content_markdown)
    parts.append("The full report is attached as a PDF.")
    return "\n\n".join(parts)


def _send_sync(msg: EmailMessage) -> None:
    cfg = get_settings()
    ctx = ssl.create_default_context()
    if cfg.smtp_security == "ssl":
        server: smtplib.SMTP = smtplib.SMTP_SSL(cfg.smtp_host, cfg.smtp_port, timeout=30, context=ctx)
    else:
        server = smtplib.SMTP(cfg.smtp_host, cfg.smtp_port, timeout=30)
    try:
        server.ehlo()
        if cfg.smtp_security == "starttls":
            server.starttls(context=ctx)
            server.ehlo()
        if cfg.smtp_username:
            server.login(cfg.smtp_username, cfg.smtp_password)
        server.send_message(msg)
    finally:
        try:
            server.quit()
        except Exception:  # noqa: BLE001 - connection already gone
            pass


async def send_report(
    db: AsyncSession,
    report: AnalystReport,
    sender_user_id: str,
    sender_name: str,
    sender_email: Optional[str],
    to: List[str],
    cc: List[str],
    subject: Optional[str],
    message: Optional[str],
    attach_pdf: bool = True,
    include_body: bool = True,
    author_name: Optional[str] = None,
) -> ReportEmailLog:
    """`sender_*` is who is sending (From name, Reply-To); `author_name` is who wrote the report (PDF + header). They differ
    when someone shares a colleague's published report."""
    author = author_name or sender_name
    cfg = get_settings()
    if not cfg.smtp_host:
        raise EmailNotConfigured("Email is not set up on this server. Ask an admin to set smtp_host.")
    recipients = validate_recipients(to, cc)

    from_name, from_addr = parseaddr(cfg.smtp_from or cfg.smtp_username)
    if not from_addr:
        raise EmailNotConfigured("Email is not set up on this server: smtp_from is missing.")
    subject = (subject or "").strip() or f"{report.title or report.company_name} — research report"
    # Header injection guard: no CR/LF may reach a header.
    subject = re.sub(r"[\r\n]+", " ", subject)[:250]

    msg = EmailMessage()
    msg["Subject"] = subject
    # Sent from the firm's address on the analyst's behalf; replies go to the analyst.
    msg["From"] = formataddr((f"{sender_name} via {from_name}" if from_name else sender_name, from_addr))
    msg["To"] = ", ".join(a.strip() for a in to if a.strip())
    if any(a.strip() for a in cc):
        msg["Cc"] = ", ".join(a.strip() for a in cc if a.strip())
    if sender_email and _EMAIL_RE.match(sender_email):
        msg["Reply-To"] = formataddr((sender_name, sender_email))
    msg["Message-ID"] = make_msgid()
    msg.set_content(_plain_text(report, message))
    msg.add_alternative(_email_html(report, author, message, include_body), subtype="html")

    if attach_pdf:
        from app.services.report_pdf import build_report_pdf, report_pdf_filename
        pdf = await asyncio.to_thread(build_report_pdf, report, author)
        msg.add_attachment(pdf, maintype="application", subtype="pdf", filename=report_pdf_filename(report))

    log = ReportEmailLog(report_id=report.id, user_id=sender_user_id, recipients=[a for _, a in getaddresses(recipients)], subject=subject)
    try:
        await asyncio.to_thread(_send_sync, msg)
        log.status = "sent"
    except Exception as e:  # noqa: BLE001 - recorded and reported to the caller
        log.status = "failed"
        log.error = str(e)[:500]
    db.add(log)
    await db.commit()
    await db.refresh(log)
    return log


async def history(db: AsyncSession, report_id: int, limit: int = 20) -> List[ReportEmailLog]:
    result = await db.execute(
        select(ReportEmailLog).where(ReportEmailLog.report_id == report_id).order_by(ReportEmailLog.created_at.desc()).limit(limit)
    )
    return list(result.scalars().all())
