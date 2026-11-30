"""
Report Repository API
Phase A: Draft clipboard endpoints (backend replacement for localStorage)
Phase B: Analyst report CRUD + PDF export
"""
from fastapi import APIRouter, HTTPException, Depends, Query, File, UploadFile
from fastapi.responses import StreamingResponse, FileResponse
from pydantic import BaseModel, Field
from typing import Optional, List, Any, Dict
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import datetime
import asyncio
import io

from app.database.connection import get_db_session
from app.database.models import AnalystReport, User
from app.auth.deps import get_current_user, verify_user_id_matches, verify_owner
from app.services import report as report_svc

router = APIRouter(prefix="/reports", tags=["Reports"])

_VALID_ITEM_TYPES = {"text", "image", "summary"}
_VALID_SOURCES = {"rag", "quant", "summary", "note"}


# ---------------------------------------------------------------------------
# Pydantic schemas
# ---------------------------------------------------------------------------

class DraftItemCreate(BaseModel):
    user_id: str = Field(..., description="Author user ID")
    portfolio_id: Optional[int] = Field(None, description="Portfolio this clip belongs to")
    item_type: str = Field(..., description="text | image | summary")
    content: Optional[str] = Field(None, description="Markdown text or summary body")
    html: Optional[str] = Field(None, description="Rich-text HTML for this clip (sanitized server-side)")
    image_url: Optional[str] = Field(None, description="Cloudinary URL for chart images")
    source: Optional[str] = Field(None, description="rag | quant | summary | note (written by the analyst)")
    session_id: Optional[str] = Field(None, description="Originating chat session ID")
    label: Optional[str] = Field(None, description="User-editable label shown in creation tab")
    sort_order: Optional[int] = Field(0, description="Display position (0 = top)")


class DraftItemUpdate(BaseModel):
    label: Optional[str] = None
    content: Optional[str] = None
    html: Optional[str] = None
    sort_order: Optional[int] = None


class ReorderRequest(BaseModel):
    ordered_ids: List[int] = Field(..., description="Item IDs in the desired display order")


class DraftItemResponse(BaseModel):
    id: int
    user_id: str
    portfolio_id: Optional[int]
    item_type: str
    content: Optional[str]
    html: Optional[str]
    image_url: Optional[str]
    source: Optional[str]
    session_id: Optional[str]
    label: Optional[str]
    sort_order: int
    created_at: str

    @classmethod
    def from_orm(cls, obj):
        return cls(
            id=obj.id,
            user_id=obj.user_id,
            portfolio_id=obj.portfolio_id,
            item_type=obj.item_type,
            content=obj.content,
            html=obj.html,
            image_url=obj.image_url,
            source=obj.source,
            session_id=obj.session_id,
            label=obj.label,
            sort_order=obj.sort_order or 0,
            created_at=obj.created_at.isoformat() + "Z" if obj.created_at else "",
        )


# ---------------------------------------------------------------------------
# Draft clipboard endpoints
# ---------------------------------------------------------------------------

@router.post("/draft/items", response_model=DraftItemResponse, status_code=201)
async def add_draft_item(
    payload: DraftItemCreate,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """
    Add a generated text block, chart image, or summary to the user's clipboard.
    Call this whenever the RAG or Quant agent produces output the analyst wants
    to include in a report.
    """
    verify_user_id_matches(payload.user_id, current_user)
    if payload.item_type not in _VALID_ITEM_TYPES:
        raise HTTPException(status_code=400, detail=f"item_type must be one of {_VALID_ITEM_TYPES}")

    if payload.source and payload.source not in _VALID_SOURCES:
        raise HTTPException(status_code=400, detail=f"source must be one of {_VALID_SOURCES}")

    if payload.item_type == "image" and not payload.image_url:
        raise HTTPException(status_code=400, detail="image_url is required for item_type='image'")

    if payload.item_type in {"text", "summary"} and not payload.content:
        raise HTTPException(status_code=400, detail="content is required for item_type='text' or 'summary'")

    item = await report_svc.add_draft_item(
        db=db,
        user_id=payload.user_id,
        portfolio_id=payload.portfolio_id,
        item_type=payload.item_type,
        content=payload.content,
        html=payload.html,
        image_url=payload.image_url,
        source=payload.source,
        session_id=payload.session_id,
        label=payload.label,
        sort_order=payload.sort_order or 0,
    )
    return DraftItemResponse.from_orm(item)


@router.get("/draft/items/{user_id}", response_model=List[DraftItemResponse])
async def get_draft_items(
    user_id: str,
    portfolio_id: Optional[int] = Query(None, description="Filter clips by portfolio"),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """
    Retrieve clipboard items for the given user, scoped to a portfolio when portfolio_id is provided.
    Sorted by sort_order then created_at.
    """
    verify_user_id_matches(user_id, current_user)
    items = await report_svc.get_draft_items(db, user_id, portfolio_id=portfolio_id)
    return [DraftItemResponse.from_orm(i) for i in items]


@router.put("/draft/items/{item_id}", response_model=DraftItemResponse)
async def update_draft_item(
    item_id: int,
    payload: DraftItemUpdate,
    user_id: str,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """
    Edit a clipboard item's label, text content, or sort position.
    Pass user_id as a query parameter.
    """
    verify_user_id_matches(user_id, current_user)
    item = await report_svc.update_draft_item(
        db=db,
        item_id=item_id,
        user_id=user_id,
        label=payload.label,
        content=payload.content,
        html=payload.html,
        sort_order=payload.sort_order,
    )
    if not item:
        raise HTTPException(status_code=404, detail="Draft item not found")
    return DraftItemResponse.from_orm(item)


@router.post("/draft/items/reorder", response_model=List[DraftItemResponse])
async def reorder_draft_items(
    payload: ReorderRequest,
    user_id: str,
    portfolio_id: Optional[int] = Query(None),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """
    Reorder clipboard items by supplying all item IDs in the desired display order.
    Pass user_id (and optionally portfolio_id) as query parameters.
    """
    verify_user_id_matches(user_id, current_user)
    items = await report_svc.reorder_draft_items(db, user_id, payload.ordered_ids, portfolio_id=portfolio_id)
    return [DraftItemResponse.from_orm(i) for i in items]


@router.delete("/draft/items/{item_id}", status_code=200)
async def delete_draft_item(
    item_id: int,
    user_id: str,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """
    Remove a single clipboard item.
    Pass user_id as a query parameter.
    """
    verify_user_id_matches(user_id, current_user)
    success = await report_svc.delete_draft_item(db, item_id, user_id)
    if not success:
        raise HTTPException(status_code=404, detail="Draft item not found")
    return {"message": "Item removed", "item_id": item_id}


@router.delete("/draft/items/user/{user_id}", status_code=200)
async def clear_draft_items(
    user_id: str,
    portfolio_id: Optional[int] = Query(None, description="Clear only clips for this portfolio"),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """
    Clear clipboard items for a user. When portfolio_id is supplied, only clips for that portfolio are removed.
    """
    verify_user_id_matches(user_id, current_user)
    count = await report_svc.clear_draft_items(db, user_id, portfolio_id=portfolio_id)
    return {"message": f"Cleared {count} item(s)", "user_id": user_id, "deleted": count}


# ---------------------------------------------------------------------------
# Phase B — Analyst Report schemas
# ---------------------------------------------------------------------------

class ReportCreate(BaseModel):
    user_id: str = Field(..., description="Author user ID")
    title: Optional[str] = Field(None, max_length=300, description="Report headline; defaults to the company name")
    company_name: str
    ticker: Optional[str] = None
    content_markdown: Optional[str] = None
    content_html: Optional[str] = Field(None, description="Rich-text HTML — primary format, sanitized server-side")
    image_urls: Optional[List[str]] = Field(default_factory=list)
    source_session_ids: Optional[List[str]] = Field(default_factory=list)
    portfolio_id: Optional[int] = None


class ReportUpdate(BaseModel):
    title: Optional[str] = Field(None, max_length=300)
    company_name: Optional[str] = None
    ticker: Optional[str] = None
    content_markdown: Optional[str] = None
    content_html: Optional[str] = None
    image_urls: Optional[List[str]] = None
    source_session_ids: Optional[List[str]] = None
    portfolio_id: Optional[int] = None


class ReportResponse(BaseModel):
    id: int
    user_id: str
    author_name: str
    title: Optional[str] = None
    company_name: str
    ticker: Optional[str]
    content_markdown: Optional[str]
    content_html: Optional[str]
    image_urls: List[str]
    source_session_ids: List[str]
    portfolio_id: Optional[int]
    status: str
    published_at: Optional[str] = None
    created_at: str
    updated_at: str

    @classmethod
    async def from_orm_async(cls, r: AnalystReport, db: AsyncSession = None):
        return cls(
            id=r.id,
            user_id=r.user_id,
            author_name=(await report_svc.resolve_author_name(db, r.user_id)) if db else r.user_id,
            title=r.title,
            company_name=r.company_name,
            ticker=r.ticker,
            content_markdown=r.content_markdown,
            content_html=r.content_html,
            image_urls=r.image_urls or [],
            source_session_ids=r.source_session_ids or [],
            portfolio_id=r.portfolio_id,
            status=r.status.value if r.status else "draft",
            published_at=r.published_at.isoformat() + "Z" if getattr(r, "published_at", None) else None,
            created_at=r.created_at.isoformat() + "Z" if r.created_at else "",
            updated_at=r.updated_at.isoformat() + "Z" if r.updated_at else "",
        )


class ReportListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: List[ReportResponse]


# ---------------------------------------------------------------------------
# Phase B — Analyst Report CRUD endpoints
# ---------------------------------------------------------------------------

class ReportFromDraftRequest(BaseModel):
    company_name: str
    ticker: Optional[str] = None
    portfolio_id: Optional[int] = None
    source_session_ids: Optional[List[str]] = Field(default_factory=list)
    clear_draft: bool = Field(True, description="Clear clipboard after creating the report")


@router.post("/from-draft/{user_id}", response_model=ReportResponse, status_code=201)
async def create_report_from_draft(
    user_id: str,
    payload: ReportFromDraftRequest,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """
    One-shot endpoint for the creation tab. Reads all staged clipboard items,
    assembles them into a report, and optionally clears the clipboard.
    """
    verify_user_id_matches(user_id, current_user)
    try:
        report = await report_svc.create_report_from_draft(
            db=db,
            user_id=user_id,
            company_name=payload.company_name,
            ticker=payload.ticker,
            source_session_ids=payload.source_session_ids,
            portfolio_id=payload.portfolio_id,
            clear_draft=payload.clear_draft,
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))

    return await ReportResponse.from_orm_async(report, db)


@router.post("", response_model=ReportResponse, status_code=201)
async def create_report(
    payload: ReportCreate,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Save an assembled analyst report. Status starts as 'draft'."""
    verify_user_id_matches(payload.user_id, current_user)
    report = await report_svc.create_report(
        db=db,
        user_id=payload.user_id,
        company_name=payload.company_name,
        ticker=payload.ticker,
        content_markdown=payload.content_markdown,
        content_html=payload.content_html,
        image_urls=payload.image_urls,
        source_session_ids=payload.source_session_ids,
        portfolio_id=payload.portfolio_id,
        title=payload.title,
    )
    return await ReportResponse.from_orm_async(report, db)


# ---------------------------------------------------------------------------
# Editor helpers: writing assist, images, email availability
# (declared before /{report_id} routes so their literal paths win)
# ---------------------------------------------------------------------------

class AssistRequest(BaseModel):
    action: str = Field(..., description="improve | shorten | expand | simplify | professional | bullets | summarize | fix | headline | continue | custom")
    html: str = Field("", max_length=30_000, description="The selected HTML fragment")
    instruction: Optional[str] = Field(None, max_length=1000, description="Free-text instruction for action=custom")
    context: Optional[str] = Field(None, max_length=8000, description="Plain text around the selection, for tone and facts")
    title: Optional[str] = Field(None, max_length=300)
    company: Optional[str] = Field(None, max_length=300)
    portfolio_id: Optional[int] = None


class AssistResponse(BaseModel):
    html: str


@router.post("/assist", response_model=AssistResponse)
async def assist_writing(
    payload: AssistRequest,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Rewrite / shorten / expand / bullet-ize a selection of the report, or continue writing from it."""
    from app.services import report_assist, run_context
    from app.services.llm_providers.factory import ProviderNotConfigured
    try:
        async with run_context.run_context(db, current_user.id, payload.portfolio_id, roles=("writer",)):
            out = await report_assist.assist(payload.action, payload.html, payload.instruction, payload.context,
                                             payload.title, payload.company)
    except (ValueError, ProviderNotConfigured) as e:
        raise HTTPException(status_code=400, detail=str(e))
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001 - provider/network errors: show a plain message
        raise HTTPException(status_code=502, detail=f"Writing assist failed: {str(e)[:300]}")
    return AssistResponse(html=out)


@router.post("/images", status_code=201)
async def upload_report_image(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
):
    """Upload an image pasted or dropped into the editor. Returns {"url"} to embed."""
    from app.services import report_assets
    data = await file.read(report_assets.MAX_IMAGE_BYTES + 1)
    try:
        url = await report_assets.save_image(data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"url": url}


@router.get("/images/{name}", include_in_schema=False)
async def get_report_image(name: str):
    """Serve an uploaded report image. Unauthenticated by design: names are unguessable 128-bit tokens (see report_assets)."""
    from app.services import report_assets
    path = report_assets.local_path_for(name)
    if not path:
        raise HTTPException(status_code=404, detail="Image not found")
    return FileResponse(path, headers={"Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff"})


@router.get("/email/status")
async def email_status(current_user: User = Depends(get_current_user)):
    """Whether report email is set up on this server, and its limits."""
    from app.services import report_email
    return report_email.status()


@router.get("/repository/stats")
async def get_repository_stats(
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """
    Fund Manager dashboard stats — published reports only.

    Returns:
    - total_published: total report count
    - by_recommendation: { buy, sell, hold, unrated } counts
    - top_companies: top 10 companies by report count
    - top_analysts: top 10 analysts by report count
    - recent_reports: 5 most recently published report cards
    """
    return await report_svc.get_repository_stats(db)


@router.get("/user/{user_id}", response_model=ReportListResponse)
async def list_user_reports(
    user_id: str,
    status: Optional[str] = Query(None, description="draft | published"),
    company: Optional[str] = None,
    ticker: Optional[str] = None,
    portfolio_id: Optional[int] = None,
    from_date: Optional[datetime] = Query(None, description="ISO date — earliest created_at"),
    to_date: Optional[datetime] = Query(None, description="ISO date — latest created_at"),
    q: Optional[str] = Query(None, max_length=200, description="Match title, company or ticker"),
    sort: str = Query("created", pattern="^(created|updated)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """List an analyst's own reports with optional filters."""
    verify_user_id_matches(user_id, current_user)
    result = await report_svc.list_reports(
        db=db, user_id=user_id, status=status,
        company=company, ticker=ticker,
        portfolio_id=portfolio_id, from_date=from_date, to_date=to_date,
        page=page, page_size=page_size, text_query=q, sort=sort,
    )
    return ReportListResponse(
        total=result["total"], page=result["page"], page_size=result["page_size"],
        items=[await ReportResponse.from_orm_async(r, db) for r in result["items"]],
    )


@router.get("", response_model=ReportListResponse)
async def list_published_reports(
    company: Optional[str] = None,
    ticker: Optional[str] = None,
    author: Optional[str] = Query(None, description="Filter by author user_id"),
    portfolio_id: Optional[int] = None,
    from_date: Optional[datetime] = Query(None, description="ISO date — earliest created_at"),
    to_date: Optional[datetime] = Query(None, description="ISO date — latest created_at"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Fund Manager view — all published reports with optional filters, most recently published first."""
    result = await report_svc.list_reports(
        db=db, user_id=author, status="published",
        company=company, ticker=ticker,
        portfolio_id=portfolio_id, from_date=from_date, to_date=to_date,
        page=page, page_size=page_size, sort="published",
    )
    return ReportListResponse(
        total=result["total"], page=result["page"], page_size=result["page_size"],
        items=[await ReportResponse.from_orm_async(r, db) for r in result["items"]],
    )


@router.get("/search", response_model=ReportListResponse)
async def search_reports(
    q: str = Query(..., min_length=2, description="Full-text search query"),
    status: Optional[str] = Query("published", description="draft | published"),
    company: Optional[str] = None,
    ticker: Optional[str] = None,
    author: Optional[str] = None,
    from_date: Optional[datetime] = Query(None, description="ISO date — earliest created_at"),
    to_date: Optional[datetime] = Query(None, description="ISO date — latest created_at"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Full-text search across report company and body. Powered by Postgres tsvector."""
    result = await report_svc.search_reports(
        db=db, q=q, status=status, user_id=author,
        company=company, ticker=ticker,
        from_date=from_date, to_date=to_date,
        page=page, page_size=page_size,
    )
    return ReportListResponse(
        total=result["total"], page=result["page"], page_size=result["page_size"],
        items=[await ReportResponse.from_orm_async(r, db) for r in result["items"]],
    )


@router.get("/{report_id}", response_model=ReportResponse)
async def get_report(
    report_id: int,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Get a single report by ID."""
    report = await report_svc.get_report(db, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    if (report.status.value if report.status else "draft") == "draft":
        verify_owner(report.user_id, current_user)
    return await ReportResponse.from_orm_async(report, db)


@router.put("/{report_id}", response_model=ReportResponse)
async def update_report(
    report_id: int,
    payload: ReportUpdate,
    user_id: str,
    autosave: bool = Query(False, description="Editor autosave: update without adding a version to history"),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Update a report's content or metadata. Only the author can edit. Explicit saves add a version to history."""
    verify_user_id_matches(user_id, current_user)
    existing = await report_svc.get_report(db, report_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Report not found")
    verify_owner(existing.user_id, current_user)

    report = await report_svc.update_report(
        db=db, report_id=report_id, user_id=user_id,
        patch=payload.model_dump(exclude_none=True), snapshot=not autosave,
    )
    if not report:
        raise HTTPException(status_code=404, detail="Report not found or not owned by user")
    return await ReportResponse.from_orm_async(report, db)


@router.post("/{report_id}/publish", response_model=ReportResponse)
async def publish_report(
    report_id: int,
    user_id: str,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Publish a draft report so Fund Managers can see it in the repository."""
    verify_user_id_matches(user_id, current_user)
    report = await report_svc.publish_report(db, report_id, user_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found or not owned by user")
    return await ReportResponse.from_orm_async(report, db)


@router.post("/{report_id}/unpublish", response_model=ReportResponse)
async def unpublish_report(
    report_id: int,
    user_id: str,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Revert a published report back to draft."""
    verify_user_id_matches(user_id, current_user)
    report = await report_svc.unpublish_report(db, report_id, user_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found or not owned by user")
    return await ReportResponse.from_orm_async(report, db)


@router.delete("/{report_id}", status_code=200)
async def delete_report(
    report_id: int,
    user_id: str,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Permanently delete a report. Only the author can delete."""
    verify_user_id_matches(user_id, current_user)
    success = await report_svc.delete_report(db, report_id, user_id)
    if not success:
        raise HTTPException(status_code=404, detail="Report not found or not owned by user")
    return {"message": "Report deleted", "report_id": report_id}


# ---------------------------------------------------------------------------
# Version history + duplicate
# ---------------------------------------------------------------------------

class ReportVersionResponse(BaseModel):
    id: int
    report_id: int
    title: Optional[str]
    word_count: int
    created_at: str
    content_html: Optional[str] = None


def _version_out(v, with_content: bool = False) -> ReportVersionResponse:
    return ReportVersionResponse(
        id=v.id, report_id=v.report_id, title=v.title, word_count=v.word_count or 0,
        created_at=v.created_at.isoformat() + "Z" if v.created_at else "",
        content_html=v.content_html if with_content else None,
    )


async def _owned_report(db: AsyncSession, report_id: int, current_user: User):
    report = await report_svc.get_report(db, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    verify_owner(report.user_id, current_user)
    return report


@router.get("/{report_id}/versions", response_model=List[ReportVersionResponse])
async def list_report_versions(
    report_id: int,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Saved versions of a report, newest first (content omitted — fetch one to preview it)."""
    await _owned_report(db, report_id, current_user)
    return [_version_out(v) for v in await report_svc.list_versions(db, report_id)]


@router.get("/{report_id}/versions/{version_id}", response_model=ReportVersionResponse)
async def get_report_version(
    report_id: int,
    version_id: int,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    await _owned_report(db, report_id, current_user)
    for v in await report_svc.list_versions(db, report_id):
        if v.id == version_id:
            return _version_out(v, with_content=True)
    raise HTTPException(status_code=404, detail="Version not found")


@router.post("/{report_id}/versions/{version_id}/restore", response_model=ReportResponse)
async def restore_report_version(
    report_id: int,
    version_id: int,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Make an earlier version current. The state being replaced stays in history."""
    report = await _owned_report(db, report_id, current_user)
    restored = await report_svc.restore_version(db, report_id, version_id, report.user_id)
    if not restored:
        raise HTTPException(status_code=404, detail="Version not found")
    return await ReportResponse.from_orm_async(restored, db)


@router.post("/{report_id}/duplicate", response_model=ReportResponse, status_code=201)
async def duplicate_report(
    report_id: int,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Copy one of your reports into a new draft."""
    report = await _owned_report(db, report_id, current_user)
    copy = await report_svc.duplicate_report(db, report_id, report.user_id)
    return await ReportResponse.from_orm_async(copy, db)


# ---------------------------------------------------------------------------
# Email
# ---------------------------------------------------------------------------

class ReportEmailRequest(BaseModel):
    to: List[str] = Field(..., min_length=1, max_length=200)
    cc: List[str] = Field(default_factory=list, max_length=200)
    subject: Optional[str] = Field(None, max_length=250)
    message: Optional[str] = Field(None, max_length=5000, description="Personal note shown above the report")
    attach_pdf: bool = True
    include_body: bool = Field(True, description="Also put the report itself in the email body")


class ReportEmailLogResponse(BaseModel):
    id: int
    recipients: List[str]
    subject: Optional[str]
    status: str
    error: Optional[str]
    created_at: str


def _email_log_out(row) -> ReportEmailLogResponse:
    return ReportEmailLogResponse(
        id=row.id, recipients=row.recipients or [], subject=row.subject, status=row.status or "sent",
        error=row.error, created_at=row.created_at.isoformat() + "Z" if row.created_at else "",
    )


@router.post("/{report_id}/email", response_model=ReportEmailLogResponse)
async def email_report(
    report_id: int,
    payload: ReportEmailRequest,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """Email a report (PDF attached): any of your own, or any published report in the repository.
    Fails with 502 if the mail server rejects it; every attempt is logged."""
    from app.services import report_email
    report = await report_svc.get_report(db, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    if (report.status.value if report.status else "draft") != "published":
        verify_owner(report.user_id, current_user)
    sender_name = await report_svc.resolve_author_name(db, str(current_user.id))
    try:
        log = await report_email.send_report(
            db, report, sender_user_id=str(current_user.id), sender_name=sender_name,
            sender_email=getattr(current_user, "email", None),
            to=payload.to, cc=payload.cc, subject=payload.subject, message=payload.message,
            attach_pdf=payload.attach_pdf, include_body=payload.include_body,
            author_name=await report_svc.resolve_author_name(db, report.user_id),
        )
    except report_email.EmailNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if log.status != "sent":
        raise HTTPException(status_code=502, detail=f"The mail server did not accept the email: {log.error or 'unknown error'}")
    return _email_log_out(log)


@router.get("/{report_id}/email/history", response_model=List[ReportEmailLogResponse])
async def report_email_history(
    report_id: int,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    from app.services import report_email
    await _owned_report(db, report_id, current_user)
    return [_email_log_out(r) for r in await report_email.history(db, report_id)]


# ---------------------------------------------------------------------------
# PDF export
# ---------------------------------------------------------------------------

@router.get("/{report_id}/export/pdf")
async def export_report_pdf(
    report_id: int,
    inline: bool = False,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
):
    """
    Export a report as a downloadable PDF.
    Renders metadata header + markdown body + embedded chart images.
    """
    try:
        from app.services.report_pdf import build_report_pdf, report_pdf_filename
    except ImportError:
        raise HTTPException(
            status_code=501,
            detail="PDF export requires fpdf2. Install with: pip install fpdf2",
        )

    report = await report_svc.get_report(db, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    if (report.status.value if report.status else "draft") == "draft":
        verify_owner(report.user_id, current_user)

    author = await report_svc.resolve_author_name(db, report.user_id)
    pdf_bytes = await asyncio.to_thread(build_report_pdf, report, author)
    filename = report_pdf_filename(report)
    disposition = f'inline; filename="{filename}"' if inline else f'attachment; filename="{filename}"'

    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": disposition,
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )
