"""
Database models for portfolio and session management
"""
from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, JSON, Text, Boolean, Enum as SQLEnum, Float, Date, Index, TypeDecorator
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import relationship
from datetime import datetime
from typing import Optional
import enum

Base = declarative_base()

class EncryptedJSON(TypeDecorator):
    """
    A SQLAlchemy TypeDecorator that transparently encrypts dictionaries into a JSON wrapper `{"_encrypted": "token..."}`
    before saving to the database, and decrypts them back into dictionaries when loaded.
    This allows us to secure credentials while keeping the underlying column type as JSON.
    """
    impl = JSON
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        from app.core.security import encrypt_dict
        # We wrap it so that the database stores a valid JSON object
        encrypted_token = encrypt_dict(value)
        return {"_encrypted": encrypted_token}

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        # If it's a legacy plain JSON dictionary (unencrypted), return it as-is
        if isinstance(value, dict) and "_encrypted" not in value:
            return value
        # If it's encrypted, decrypt it
        if isinstance(value, dict) and "_encrypted" in value:
            from app.core.security import decrypt_dict
            return decrypt_dict(value["_encrypted"])
        return value


class User(Base):
    """Analyst / Fund Manager user account"""
    __tablename__ = "users"

    id              = Column(Integer, primary_key=True, index=True)
    email           = Column(String, unique=True, nullable=False, index=True)
    username        = Column(String, unique=True, nullable=False, index=True)
    full_name       = Column(String, nullable=True)
    role            = Column(String, default="analyst", nullable=False)  # analyst | fund_manager | admin
    hashed_password = Column(String, nullable=False)
    is_active       = Column(Boolean, default=True)
    # Bumped on logout / password change to invalidate every access+refresh
    # token issued before that point — JWTs are otherwise stateless and would
    # stay valid until natural expiry even after "logout".
    token_version   = Column(Integer, default=0, nullable=False)
    created_at      = Column(DateTime, default=datetime.utcnow)
    updated_at      = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class RefreshToken(Base):
    """One refresh token. Used once: a refresh marks it used and issues the next token in the same family (one family per
    sign-in on a device). A used token presented again, outside a short grace window, means it was copied: the whole family
    is revoked. Logout revokes the family; a password change or "sign out everywhere" revokes every family of the user."""
    __tablename__ = "refresh_tokens"

    jti        = Column(String(64), primary_key=True)
    user_id    = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    family     = Column(String(64), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    used_at    = Column(DateTime, nullable=True)
    revoked_at = Column(DateTime, nullable=True)
    user_agent = Column(String(255), nullable=True)


class AgentType(str, enum.Enum):
    """Enum for different agent types"""
    RAG = "rag"
    QUANT = "quant"


class TaskStatus(str, enum.Enum):
    """Enum for background task tracking"""
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class MessageRole(str, enum.Enum):
    """Enum for message roles"""
    USER = "user"
    ASSISTANT = "assistant"
    SYSTEM = "system"


class Portfolio(Base):
    """Portfolio model to store company collections for RAG filtering"""
    __tablename__ = "portfolios"
    
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, nullable=False, index=True)
    name = Column(String, nullable=False)
    company_names = Column(JSON, nullable=False)  # List of company names
    description = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    
    # Relationships
    sessions = relationship("Session", back_populates="portfolio", cascade="all, delete-orphan")
    chat_sessions = relationship("ChatSession", back_populates="portfolio", cascade="all, delete-orphan")
    analyst_reports = relationship("AnalystReport", back_populates="portfolio", cascade="all, delete-orphan")
    analysis_tasks = relationship("AnalysisTask", back_populates="portfolio", cascade="all, delete-orphan")
    report_draft_items = relationship("ReportDraftItem", back_populates="portfolio", cascade="all, delete-orphan")


class Session(Base):
    """Session model to track active portfolio sessions (legacy - for backwards compatibility)"""
    __tablename__ = "sessions"
    
    id = Column(String, primary_key=True, index=True)  # thread_id
    portfolio_id = Column(Integer, ForeignKey("portfolios.id"), nullable=False)
    user_id = Column(String, nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    last_accessed = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    
    # Relationship
    portfolio = relationship("Portfolio", back_populates="sessions")


class ChatSession(Base):
    """Chat session model - tracks conversations across different agents"""
    __tablename__ = "chat_sessions"
    
    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(String, unique=True, nullable=False, index=True)  # thread_id/session_id
    user_id = Column(String, nullable=False, index=True)
    portfolio_id = Column(Integer, ForeignKey("portfolios.id"), nullable=True)  # Optional
    agent_type = Column(SQLEnum(AgentType, values_callable=lambda enum_cls: [e.value for e in enum_cls]), nullable=False, index=True)  # rag or quant
    # Summarised 
    summary: Optional[str] = Column(String(2000), nullable=True, comment="LLM-generated session summary")
    summary_updated_at: Optional[DateTime] = Column(DateTime, nullable=True, comment="Last summary update timestamp")

    
    # Session metadata
    title = Column(String, nullable=True)  # Auto-generated or user-provided title
    is_active = Column(Boolean, default=True)
    session_metadata = Column(JSON, nullable=True)  # Extra context: {type, companies, portfolio_name}
    
    # Timestamps
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    last_message_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    
    # Relationships
    portfolio = relationship("Portfolio", back_populates="chat_sessions")
    messages = relationship("ChatMessage", back_populates="chat_session", cascade="all, delete-orphan", order_by="ChatMessage.created_at")


class ChatMessage(Base):
    """Individual chat messages within a session"""
    __tablename__ = "chat_messages"
    
    id = Column(Integer, primary_key=True, index=True)
    chat_session_id = Column(Integer, ForeignKey("chat_sessions.id"), nullable=False, index=True)
    
    # Message content
    role = Column(SQLEnum(MessageRole, values_callable=lambda enum_cls: [e.value for e in enum_cls]), nullable=False)
    content = Column(Text, nullable=False)
    
    # Additional metadata - renamed from 'metadata' to 'message_metadata' to avoid SQLAlchemy conflict
    message_metadata = Column(JSON, nullable=True)
    token_count = Column(Integer, nullable=True)
    
    # Timestamps
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    
    # Relationship
    chat_session = relationship("ChatSession", back_populates="messages")


class ConsolidatedSummary(Base):
    """Stores consolidated summaries generated across multiple chat sessions"""
    __tablename__ = "consolidated_summaries"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, nullable=False, index=True)
    session_ids = Column(JSON, nullable=False)           # List[str] of source session IDs
    detected_type = Column(String, nullable=False)       # "rag", "compare", or "quant"
    title = Column(String, nullable=True)
    summary = Column(Text, nullable=False)
    sessions_included = Column(Integer, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class ReportStatus(str, enum.Enum):
    DRAFT     = "draft"
    PUBLISHED = "published"


class AnalystReport(Base):
    """Saved analyst report — the permanent record after assembly"""
    __tablename__ = "analyst_reports"

    id                 = Column(Integer, primary_key=True, index=True)
    user_id            = Column(String, nullable=False, index=True)
    title              = Column(String, nullable=True)   # analyst-chosen headline; falls back to company_name
    company_name       = Column(String, nullable=False, index=True)
    ticker             = Column(String, nullable=True, index=True)
    content_markdown   = Column(Text, nullable=True)
    content_html       = Column(Text, nullable=True)  # sanitized rich-text HTML — primary format
    image_urls         = Column(JSON, default=list)
    source_session_ids = Column(JSON, default=list)
    portfolio_id       = Column(Integer, ForeignKey("portfolios.id"), nullable=True)
    status             = Column(SQLEnum(ReportStatus, values_callable=lambda enum_cls: [e.value for e in enum_cls], native_enum=False), default="draft", index=True)
    published_at       = Column(DateTime, nullable=True, index=True)
    created_at         = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at         = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    portfolio = relationship("Portfolio", foreign_keys=[portfolio_id], back_populates="analyst_reports")


class AnalystReportVersion(Base):
    """Snapshot of a report taken on each explicit save (autosaves don't snapshot), so an analyst can roll back."""
    __tablename__ = "analyst_report_versions"

    id           = Column(Integer, primary_key=True, index=True)
    report_id    = Column(Integer, ForeignKey("analyst_reports.id", ondelete="CASCADE"), nullable=False, index=True)
    title        = Column(String, nullable=True)
    content_html = Column(Text, nullable=True)
    word_count   = Column(Integer, default=0)
    created_at   = Column(DateTime, default=datetime.utcnow, index=True)


class ReportEmailLog(Base):
    """One row per report email sent — shown as send history on My Reports."""
    __tablename__ = "report_email_log"

    id          = Column(Integer, primary_key=True, index=True)
    report_id   = Column(Integer, ForeignKey("analyst_reports.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id     = Column(String, nullable=False, index=True)
    recipients  = Column(JSON, default=list)
    subject     = Column(String, nullable=True)
    status      = Column(String, default="sent")   # sent | failed
    error       = Column(Text, nullable=True)
    created_at  = Column(DateTime, default=datetime.utcnow, index=True)


class ReportDraftItem(Base):
    """Staging clipboard — replaces localStorage for report creation"""
    __tablename__ = "report_draft_items"

    id           = Column(Integer, primary_key=True, index=True)
    user_id      = Column(String, nullable=False, index=True)
    portfolio_id = Column(Integer, ForeignKey("portfolios.id"), nullable=True, index=True)  # scopes clip to a portfolio
    item_type    = Column(String, nullable=False)   # "text" | "image" | "summary"
    content      = Column(Text, nullable=True)       # markdown text or summary
    html         = Column(Text, nullable=True)       # sanitized rich-text HTML for this clip
    image_url    = Column(String, nullable=True)     # Cloudinary URL for charts
    source       = Column(String, nullable=True)     # "rag" | "quant" | "summary"
    session_id   = Column(String, nullable=True)     # originating chat session
    label        = Column(String, nullable=True)     # user-editable label
    sort_order   = Column(Integer, default=0)
    created_at   = Column(DateTime, default=datetime.utcnow)

    portfolio = relationship("Portfolio", back_populates="report_draft_items")


class Integration(Base):
    """Integration model to store data source connector configurations"""
    __tablename__ = "integrations"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, nullable=False, index=True)
    vendor = Column(String, nullable=False)  # sharepoint, google_drive, azure_blob, aws_s3, sftp
    name = Column(String, nullable=False)  # User-friendly name for this integration
    url = Column(String, nullable=True)  # Connection URL (for SharePoint, Azure, etc.)

    # Authentication credentials (stored as JSON for flexibility)
    credentials = Column(EncryptedJSON, nullable=False)  # {client_id, client_secret, user_id, folder_path, etc}

    # Connection status
    status = Column(String, default="active")  # active, disconnected, error
    last_sync = Column(DateTime, nullable=True)

    # Metadata
    description = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class Form4Transaction(Base):
    """SEC Form 4 insider trading transaction model"""
    __tablename__ = 'form4_transactions'

    id = Column(Integer, primary_key=True, autoincrement=True)
    accession_number = Column(String, index=True, nullable=False)  # Unique SEC filing ID
    document_type = Column(String, nullable=True)          # "4" = original, "4/A" = amendment
    period_of_report = Column(String, nullable=True)       # Date the transactions relate to
    issuer_symbol = Column(String, index=True, nullable=False)
    issuer_name = Column(String, nullable=True)
    rpt_owner_name = Column(String, index=True, nullable=False)
    rpt_owner_title = Column(String, nullable=True)
    is_director = Column(Boolean, default=False)
    is_officer = Column(Boolean, default=False)
    is_ten_percent_owner = Column(Boolean, default=False)
    transaction_date = Column(Date, index=True, nullable=True)
    transaction_code = Column(String, nullable=True)
    transaction_shares = Column(Float, nullable=True)
    transaction_price_per_share = Column(Float, nullable=True)
    transaction_acquired_disposed_code = Column(String, nullable=True)  # A or D
    security_title = Column(String, nullable=True)
    transaction_value = Column(Float, nullable=True)  # shares * price
    has_common_stock = Column(Boolean, default=True, nullable=False)  # False = dummy row (no common stock in filing)
    ingested_at = Column(DateTime, default=datetime.utcnow)  # Tracks when this row was populated

    __table_args__ = (
        Index('idx_symbol_date', 'issuer_symbol', 'transaction_date'),
    )


class AnalysisTask(Base):
    """Tracks background agent analyses to allow users to leave the page while running"""
    __tablename__ = "analysis_tasks"

    id = Column(String, primary_key=True, index=True)  # UUID string
    user_id = Column(String, nullable=False, index=True)
    portfolio_id = Column(Integer, ForeignKey("portfolios.id"), nullable=True, index=True)
    
    agent_type = Column(SQLEnum(AgentType, values_callable=lambda enum_cls: [e.value for e in enum_cls]), nullable=False, index=True)
    task_type = Column(String, nullable=False)  # 'alpha', 'compare', 'ask', 'sql_query', etc.
    status = Column(SQLEnum(TaskStatus, values_callable=lambda enum_cls: [e.value for e in enum_cls]), default="PENDING", index=True)
    
    progress_message = Column(String, nullable=True)
    result_metadata = Column(JSON, nullable=True)  # {thread_id: "...", etc.}

    # What the run was and what came out of it, for the dashboards (app/services/run_insights.py). All optional:
    # runs made before these columns existed have them filled by `python scripts/dev.py backfill-insights`.
    title = Column(String(300), nullable=True)
    tickers = Column(JSON, nullable=True)             # ["AAPL", "MSFT"]
    summary = Column(Text, nullable=True)             # one line: the answer's first sentence, or the ALPHA stance sentence
    outcome = Column(JSON, nullable=True)             # small structured result, e.g. {"stances": {"AAPL": "Bullish"}}
    started_at = Column(DateTime, nullable=True)
    finished_at = Column(DateTime, nullable=True)
    cost_usd = Column(Float, nullable=True)
    total_tokens = Column(Integer, nullable=True)
    error_kind = Column(String, nullable=True)        # timeout | provider | no_documents | cancelled | other
    failed_step = Column(String, nullable=True)
    reviewed_at = Column(DateTime, nullable=True)
    pinned = Column(Boolean, nullable=False, default=False, server_default="false")
    tags = Column(JSON, nullable=True)
    parent_task_id = Column(String, nullable=True, index=True)   # the run this one retried / re-ran
    schedule_id = Column(Integer, ForeignKey("analysis_schedules.id", ondelete="SET NULL"), nullable=True, index=True)

    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    portfolio = relationship("Portfolio", back_populates="analysis_tasks")

    __table_args__ = (Index("idx_analysis_tasks_user_created", "user_id", "created_at"),)


class TickerSignal(Base):
    """One ticker's outcome from one ALPHA run: the overall stance and the direction of each of the five pillars, read from the
    report's own markers (no extra model call). The signal matrix, the thesis timeline and the alerts read this table."""
    __tablename__ = "ticker_signals"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(String, ForeignKey("analysis_tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String, nullable=False, index=True)
    portfolio_id = Column(Integer, ForeignKey("portfolios.id", ondelete="CASCADE"), nullable=True, index=True)
    ticker = Column(String, nullable=False, index=True)
    stance = Column(String, nullable=True)            # Bullish | Cautiously Bullish | Neutral | Cautiously Bearish | Bearish
    stance_score = Column(Integer, nullable=True)     # +2 .. -2
    pillars = Column(JSON, nullable=True)             # {"alignment": "negative", "liquidity": "mixed", ...}
    fact_counts = Column(JSON, nullable=True)         # {"pos": 14, "neg": 6, "neutral": 9}
    key_risk = Column(Text, nullable=True)
    detail = Column(JSON, nullable=True)              # {"pillars": {key: {score, recommendation, issues, ...}}, "partial", "missing", ...}
    created_at = Column(DateTime, default=datetime.utcnow, index=True)

    __table_args__ = (Index("idx_ticker_signals_user_ticker", "user_id", "ticker", "created_at"),)


class AnalysisSchedule(Base):
    """A re-run the user asked for: ALPHA on a timetable, or when a new filing for a holding arrives. Every schedule starts
    switched off (it spends model budget), and nothing runs until the user turns it on."""
    __tablename__ = "analysis_schedules"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, nullable=False, index=True)
    portfolio_id = Column(Integer, ForeignKey("portfolios.id", ondelete="CASCADE"), nullable=False, index=True)
    task_type = Column(String, nullable=False, default="alpha")
    tickers = Column(JSON, nullable=True)             # None = every holding of the portfolio
    trigger = Column(String, nullable=False, default="weekly")   # daily | weekly | monthly | new_filing
    hour_utc = Column(Integer, nullable=False, default=6)
    weekday = Column(Integer, nullable=True)          # 0 = Monday (weekly)
    enabled = Column(Boolean, nullable=False, default=False, server_default="false")
    next_run_at = Column(DateTime, nullable=True, index=True)
    last_run_at = Column(DateTime, nullable=True)
    last_task_id = Column(String, nullable=True)
    last_skip_reason = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class Document(Base):
    """Registry of documents ingested into Qdrant (a synced cache; Qdrant is the source of truth)"""
    __tablename__ = "documents"

    doc_id = Column(String, primary_key=True)  # metadata.content_hash
    ticker = Column(String, nullable=True, index=True)
    company = Column(String, nullable=True, index=True)
    form_type = Column(String, nullable=True, index=True)  # metadata.filing_type, e.g. '10-K'
    fiscal_year = Column(Integer, nullable=True, index=True)
    fiscal_quarter = Column(Integer, nullable=True)
    period_end_date = Column(String, nullable=True)
    filing_date = Column(Date, nullable=True)  # parsed from filename
    accession = Column(String, nullable=True)  # parsed from filename
    source_file = Column(String, nullable=False)  # as stored in Qdrant
    collection = Column(String, nullable=False)  # Qdrant collection it was found in
    page_count = Column(Integer, nullable=False, default=0)
    text_pages = Column(Integer, nullable=False, default=0)
    image_chunks = Column(Integer, nullable=False, default=0)
    pdf_status = Column(String, nullable=False, default="missing")  # local | missing | downloading | failed | unsupported
    page_fingerprints = Column(JSON, nullable=True)  # per-page hash for the re-download alignment check
    ingested_at = Column(DateTime, nullable=True)
    synced_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    removed = Column(Boolean, nullable=False, default=False, index=True)  # gone from Qdrant; hidden from lists


class AnalystNote(Base):
    """
    An analyst's own research note, indexed into the separate `analyst_notes` Qdrant collection.

    The SQL row is the system of record (owner, visibility, original text); Qdrant holds a derived copy of the chunks
    carrying the same owner_id/visibility so retrieval can filter by them. `owner_id` always comes from the auth token.
    """
    __tablename__ = "analyst_notes"

    note_id    = Column(String, primary_key=True)  # uuid4; also metadata.note_id / content_hash in Qdrant
    owner_id   = Column(String, nullable=False, index=True)  # users.id as string (matches the other user_id columns)
    author     = Column(String, nullable=False)  # display name captured at write time
    ticker     = Column(String, nullable=False, index=True)  # upper-case
    title      = Column(String, nullable=False)
    note_date  = Column(Date, nullable=False)
    visibility = Column(String, nullable=False, default="private")  # private | shared
    active     = Column(Boolean, nullable=False, default=True)  # owner "hide for now": False keeps the note stored but out of everyone's analysis
    input_method = Column(String, nullable=False, default="typed")  # typed | handwritten (transcribed from an image/scan, reviewed by the author)
    content    = Column(Text, nullable=False)  # original text (source of truth for re-indexing)
    chunk_count = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class AnalystNoteInclusion(Base):
    """A user's opt-in to use ANOTHER analyst's shared note in their own analysis (row present = included)."""
    __tablename__ = "analyst_note_inclusions"

    user_id    = Column(String, primary_key=True)  # users.id as string
    note_id    = Column(String, ForeignKey("analyst_notes.note_id", ondelete="CASCADE"), primary_key=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class SettingsRecord(Base):
    """One layer of user-configurable settings (see app/services/app_settings). scope: system | user | portfolio."""
    __tablename__ = "app_settings"

    scope      = Column(String, primary_key=True)
    scope_id   = Column(String, primary_key=True)
    data       = Column(JSON, nullable=False, default=dict)
    version    = Column(Integer, nullable=False, default=1)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class UsageEvent(Base):
    """Tokens spent by one model role during one request, for the monthly budget and the cost display."""
    __tablename__ = "usage_events"

    id          = Column(Integer, primary_key=True, index=True)
    user_id     = Column(String, nullable=False, index=True)
    run_label   = Column(String, nullable=True)
    role        = Column(String, nullable=False)
    model       = Column(String, nullable=False)
    prompt_tokens     = Column(Integer, nullable=False, default=0)
    completion_tokens = Column(Integer, nullable=False, default=0)
    cost_usd    = Column(Float, nullable=False, default=0.0)
    task_id     = Column(String, nullable=True, index=True)   # the background run that spent it, when there is one
    portfolio_id = Column(Integer, nullable=True, index=True)  # the portfolio it was spent in (no FK: spend history outlives it)
    priced      = Column(Boolean, nullable=False, default=True, server_default="true")  # False: the model's price is unknown
    created_at  = Column(DateTime, default=datetime.utcnow, index=True)


class UserDocument(Base):
    """A file a user brought (statement, broker note, model, scan...). Content is searchable through the `user_documents` Qdrant
    collection; this row holds ownership, status and review state. Files live under data/user_docs/<id>/."""
    __tablename__ = "user_documents"

    id          = Column(String, primary_key=True)
    user_id     = Column(String, nullable=False, index=True)
    filename    = Column(String, nullable=False)
    ext         = Column(String, nullable=False)
    sha256      = Column(String, nullable=False, index=True)
    size_bytes  = Column(Integer, nullable=False, default=0)
    doc_type    = Column(String, nullable=True)      # user's choice or the detected type (broker_note, bank_statement, model, ...)
    label       = Column(String, nullable=True)      # what the document says it is (its title)
    entity      = Column(String, nullable=True)      # company / ticker it is about
    period      = Column(String, nullable=True)      # e.g. FY2025, Q3 2025
    tags        = Column(JSON, nullable=False, default=list)
    visibility  = Column(String, nullable=False, default="private")   # private | workspace
    status      = Column(String, nullable=False, default="queued", index=True)  # queued | processing | needs_review | ready | failed
    stage       = Column(String, nullable=True)
    progress    = Column(JSON, nullable=False, default=dict)          # {"done": n, "total": n}
    error       = Column(Text, nullable=True)
    pages       = Column(Integer, nullable=False, default=0)
    stats       = Column(JSON, nullable=False, default=dict)
    reading     = Column(JSON, nullable=False, default=dict)          # how it was read (plan), for transparency
    index_policy    = Column(String, nullable=False, default="after_review")
    indexed_pages   = Column(JSON, nullable=False, default=list)      # page numbers whose chunks are in the index
    chunk_count     = Column(Integer, nullable=False, default=0)
    review_pending  = Column(Integer, nullable=False, default=0)
    corrections     = Column(JSON, nullable=False, default=dict)      # {item id: {"original", "value"}}
    confirmed       = Column(JSON, nullable=False, default=list)      # item ids a person confirmed as-is
    created_at  = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at  = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class ProviderCredential(Base):
    """A language-model provider key or address a user (or, for user_id "__workspace__", an admin for everyone) saved from Settings.
    `value_enc` is Fernet-encrypted; it is never returned by any API and never logged. `name` is the environment variable that sets the same thing."""
    __tablename__ = "provider_credentials"

    user_id    = Column(String, primary_key=True)
    name       = Column(String, primary_key=True)
    value_enc  = Column(Text, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class UserMcpServer(Base):
    """An MCP server a user connected for the quant agent. `auth_enc` (Fernet) holds the optional auth header and is never returned by any API."""
    __tablename__ = "user_mcp_servers"

    id            = Column(String, primary_key=True)
    user_id       = Column(String, nullable=False, index=True)
    name          = Column(String, nullable=False)
    url           = Column(String, nullable=False)
    description   = Column(Text, nullable=True)       # tells the supervisor when to use it
    auth_enc      = Column(Text, nullable=True)
    enabled       = Column(Boolean, nullable=False, default=True)
    allow_actions = Column(Boolean, nullable=False, default=False)   # tools that change something outside stay blocked until the user allows it
    tools         = Column(JSON, nullable=True)       # [{name, description, read_only, schema}] from the last connection test
    last_error    = Column(Text, nullable=True)
    created_at    = Column(DateTime, default=datetime.utcnow)
    updated_at    = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class UserDataSource(Base):
    """A market-data provider a user connected (Alpha Vantage, Polygon, Finnhub, Twelve Data, FMP, or their own REST API) for the quant agent.
    `auth_enc` (Fernet) holds the key; no API returns it."""
    __tablename__ = "user_data_sources"

    id          = Column(String, primary_key=True)
    user_id     = Column(String, nullable=False, index=True)
    provider    = Column(String, nullable=False)
    name        = Column(String, nullable=False)
    base_url    = Column(String, nullable=True)       # custom APIs only; the others have a fixed address
    auth_enc    = Column(Text, nullable=True)         # JSON {"value": key, "name": header/param name, "in": "header"|"query"} for custom APIs
    description = Column(Text, nullable=True)
    enabled     = Column(Boolean, nullable=False, default=True)
    last_error  = Column(Text, nullable=True)
    created_at  = Column(DateTime, default=datetime.utcnow)
    updated_at  = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
