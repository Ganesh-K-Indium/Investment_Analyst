"""
Builds the PDF for an analyst report. Shared by the download endpoint and report email.
Renders a metadata header, then the rich-text body (content_html) or, for legacy reports, the Markdown body.
"""
import re

from fpdf import FPDF

from app.database.models import AnalystReport


def build_report_pdf(report: AnalystReport, author_name: str = "") -> bytes:
    def _safe(text: str, keep_extra: bool = False) -> str:
        """Sanitize text to latin-1 range for Helvetica; replace common Unicode."""
        replacements = {
            "\u2014": "--", "\u2013": "-", "\u2018": "'", "\u2019": "'",
            "\u201c": '"', "\u201d": '"', "\u2022": "*", "\u2026": "...",
            "\u00a0": " ", "\u2212": "-",
        }
        for ch, rep in replacements.items():
            text = text.replace(ch, rep)
        if keep_extra:
            # Rich-text path: € and a few symbols are drawn with a fallback font
            # by pdf_render; everything else outside latin-1 still becomes "?".
            from app.services.pdf_render import EXTRA_GLYPHS
            return "".join(c if ord(c) < 256 or c in EXTRA_GLYPHS else "?" for c in text)
        return text.encode("latin-1", errors="replace").decode("latin-1")

    pdf = FPDF()
    family = "Helvetica"
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()

    w = pdf.epw  # effective page width (page width minus margins)

    # --- Header ---
    company_line = _safe(report.company_name + (f"  ({report.ticker})" if report.ticker else ""))
    if getattr(report, "title", None):
        pdf.set_font("Helvetica", "B", 20)
        pdf.multi_cell(w, 10, _safe(report.title), align="C")
        pdf.set_font("Helvetica", "", 12)
        pdf.set_text_color(90, 90, 90)
        pdf.multi_cell(w, 7, company_line, align="C")
        pdf.set_text_color(0, 0, 0)
    else:
        pdf.set_font("Helvetica", "B", 20)
        pdf.multi_cell(w, 10, company_line, align="C")
    pdf.ln(2)

    pdf.set_font("Helvetica", "", 10)
    pdf.cell(w, 6, f"Author: {_safe(author_name or report.user_id)}", new_x="LMARGIN", new_y="NEXT")
    pdf.cell(w, 6, f"Date: {report.created_at.strftime('%Y-%m-%d') if report.created_at else ''}", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)

    # Divider
    pdf.set_draw_color(180, 180, 180)
    pdf.line(pdf.get_x(), pdf.get_y(), pdf.get_x() + w, pdf.get_y())
    pdf.ln(4)

    # --- Body ---
    if report.content_html:
        # Rich-text path — walks the sanitized editor HTML directly (see
        # pdf_render.py) instead of fpdf2's own write_html(), which ignores
        # inline color/background on anything but heading tags, doesn't
        # understand rgb()/rgba() colors, and crashes on TipTap's
        # width="450px"-style <img> attributes.
        from app.services.pdf_render import render_content_html
        render_content_html(pdf, _safe(report.content_html, keep_extra=True))
    elif report.content_markdown:

        def render_inline(text: str) -> str:
            """Strip inline markdown markers for safe() — bold/italic handled via font switching."""
            text = re.sub(r'\*\*(.+?)\*\*', r'\1', text)
            text = re.sub(r'__(.+?)__', r'\1', text)
            text = re.sub(r'\*(.+?)\*', r'\1', text)
            text = re.sub(r'_(.+?)_', r'\1', text)
            text = re.sub(r'`(.+?)`', r'\1', text)
            return text

        def has_bold(text: str) -> bool:
            return bool(re.search(r'\*\*(.+?)\*\*|__(.+?)__', text))

        def has_italic(text: str) -> bool:
            return bool(re.search(r'(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)|(?<!_)_(?!_)(.+?)(?<!_)_(?!_)', text))

        lines = report.content_markdown.splitlines()
        i = 0
        list_counter = 0  # for ordered lists

        while i < len(lines):
            line = lines[i]
            stripped = line.strip()

            # ── Headings ──────────────────────────────────────────────────
            if stripped.startswith("#### "):
                pdf.set_font("Helvetica", "B", 11)
                pdf.multi_cell(w, 7, _safe(render_inline(stripped[5:])))
                pdf.set_font("Helvetica", "", 11)
            elif stripped.startswith("### "):
                pdf.set_font("Helvetica", "B", 12)
                pdf.multi_cell(w, 7, _safe(render_inline(stripped[4:])))
                pdf.set_font("Helvetica", "", 11)
            elif stripped.startswith("## "):
                pdf.ln(2)
                pdf.set_font("Helvetica", "B", 14)
                pdf.multi_cell(w, 9, _safe(render_inline(stripped[3:])))
                pdf.set_font("Helvetica", "", 11)
                pdf.ln(1)
            elif stripped.startswith("# "):
                pdf.ln(2)
                pdf.set_font("Helvetica", "B", 16)
                pdf.multi_cell(w, 10, _safe(render_inline(stripped[2:])))
                pdf.set_font("Helvetica", "", 11)
                pdf.ln(1)

            # ── Horizontal rule ───────────────────────────────────────────
            elif stripped in ("---", "***", "___"):
                pdf.set_draw_color(180, 180, 180)
                pdf.line(pdf.get_x(), pdf.get_y(), pdf.get_x() + w, pdf.get_y())
                pdf.ln(4)

            # ── Ordered list ──────────────────────────────────────────────
            elif re.match(r'^\d+\.\s', stripped):
                m = re.match(r'^(\d+)\.\s+(.*)', stripped)
                if m:
                    num, text = m.group(1), m.group(2)
                    indent = "    "
                    font = "B" if has_bold(text) else ""
                    pdf.set_font("Helvetica", font, 11)
                    pdf.multi_cell(w, 6, _safe(f"{indent}{num}. {render_inline(text)}"))
                    pdf.set_font("Helvetica", "", 11)

            # ── Unordered list ────────────────────────────────────────────
            elif re.match(r'^[-*+]\s', stripped):
                text = re.sub(r'^[-*+]\s+', '', stripped)
                indent = "    "
                # Detect nesting from raw indentation
                raw_indent = len(line) - len(line.lstrip())
                if raw_indent >= 4:
                    indent = "        "
                font = "B" if has_bold(text) else ""
                pdf.set_font("Helvetica", font, 11)
                pdf.multi_cell(w, 6, _safe(f"{indent}* {render_inline(text)}"))
                pdf.set_font("Helvetica", "", 11)

            # ── Blockquote ────────────────────────────────────────────────
            elif stripped.startswith("> "):
                pdf.set_font("Helvetica", "I", 10)
                pdf.set_text_color(100, 100, 100)
                pdf.multi_cell(w - 8, 6, _safe(render_inline(stripped[2:])), new_x="LMARGIN", new_y="NEXT")
                pdf.set_text_color(0, 0, 0)
                pdf.set_font("Helvetica", "", 11)

            # ── Code block (``` ... ```) ───────────────────────────────────
            elif stripped.startswith("```"):
                code_lines = []
                i += 1
                while i < len(lines) and not lines[i].strip().startswith("```"):
                    code_lines.append(lines[i])
                    i += 1
                if code_lines:
                    pdf.set_font("Courier", "", 9)
                    pdf.set_fill_color(245, 245, 245)
                    code_text = "\n".join(code_lines)
                    pdf.multi_cell(w, 5, _safe(code_text), fill=True)
                    pdf.set_fill_color(255, 255, 255)
                    pdf.set_font("Helvetica", "", 11)
                    pdf.ln(2)

            # ── Markdown table ────────────────────────────────────────────
            elif stripped.startswith("|") and "|" in stripped[1:]:
                # Collect all table rows
                table_rows = []
                while i < len(lines) and lines[i].strip().startswith("|"):
                    row = lines[i].strip()
                    # Skip separator rows (|---|---|)
                    if not re.match(r'^\|[\s\-:|]+\|$', row):
                        cells = [c.strip() for c in row.strip("|").split("|")]
                        table_rows.append(cells)
                    i += 1
                i -= 1  # outer loop will increment

                if table_rows:
                    col_count = max(len(r) for r in table_rows)
                    col_w = w / col_count
                    is_header = True
                    pdf.set_fill_color(240, 240, 240)
                    for row in table_rows:
                        pdf.set_font("Helvetica", "B" if is_header else "", 10)
                        x_start = pdf.get_x()
                        y_start = pdf.get_y()
                        max_h = 6
                        for ci, cell in enumerate(row[:col_count]):
                            pdf.set_xy(x_start + ci * col_w, y_start)
                            pdf.multi_cell(col_w, max_h, _safe(render_inline(cell)),
                                           border=1, fill=is_header, new_x="RIGHT", new_y="TOP")
                        pdf.set_xy(x_start, y_start + max_h)
                        is_header = False
                    pdf.set_fill_color(255, 255, 255)
                    pdf.set_font("Helvetica", "", 11)
                    pdf.ln(3)

            # ── HTML table (kept by turndown) ─────────────────────────────
            elif stripped.lower().startswith("<table"):
                # Collect raw HTML table lines and skip them (can't render HTML natively)
                while i < len(lines) and not lines[i].strip().lower().startswith("</table"):
                    i += 1
                pdf.set_font("Helvetica", "I", 9)
                pdf.set_text_color(130, 130, 130)
                pdf.multi_cell(w, 5, "[Table — see report in browser for full view]")
                pdf.set_text_color(0, 0, 0)
                pdf.set_font("Helvetica", "", 11)

            # ── Blank line ────────────────────────────────────────────────
            elif stripped == "":
                pdf.ln(3)

            # ── Regular paragraph (with inline bold/italic detection) ─────
            else:
                if has_bold(stripped):
                    pdf.set_font("Helvetica", "B", 11)
                elif has_italic(stripped):
                    pdf.set_font("Helvetica", "I", 11)
                else:
                    pdf.set_font("Helvetica", "", 11)
                pdf.multi_cell(w, 6, _safe(render_inline(stripped)))
                pdf.set_font("Helvetica", "", 11)

            i += 1


    return bytes(pdf.output())


def report_pdf_filename(report: AnalystReport) -> str:
    base = re.sub(r"[^A-Za-z0-9._-]+", "_", (report.title or report.company_name or "report")).strip("_") or "report"
    return f"{base}_{report.id}.pdf"
