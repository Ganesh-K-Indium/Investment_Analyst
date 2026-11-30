"""Repository: published_at for "recently published" and ordering; title and ticker in report full-text search

Revision ID: 032_report_published_search
Revises: 031_report_authoring
Create Date: 2026-11-30
"""
from alembic import op
import sqlalchemy as sa

revision = '032_report_published_search'
down_revision = '031_report_authoring'
branch_labels = None
depends_on = None


_VECTOR_WITH_TITLE = """
    setweight(to_tsvector('english', coalesce({p}title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce({p}company_name, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce({p}ticker, '')), 'A') ||
    setweight(to_tsvector('english', coalesce({p}content_markdown, '')), 'B')
"""
_VECTOR_ORIGINAL = """
    setweight(to_tsvector('english', coalesce({p}company_name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce({p}content_markdown, '')), 'B')
"""


def _set_search_function(expr: str) -> None:
    conn = op.get_bind()
    if conn.dialect.name != 'postgresql':
        return
    conn.execute(sa.text(f"""
        CREATE OR REPLACE FUNCTION analyst_reports_search_vector_update() RETURNS trigger AS $$
        BEGIN
            NEW.search_vector := {expr.format(p='NEW.')};
            RETURN NEW;
        END
        $$ LANGUAGE plpgsql;
    """))
    conn.execute(sa.text(f"UPDATE analyst_reports SET search_vector = {expr.format(p='')}"))


def upgrade() -> None:
    # When a report was published; updated_at moves on every edit, so it can't stand in for this.
    op.add_column('analyst_reports', sa.Column('published_at', sa.DateTime(), nullable=True))
    op.create_index('ix_analyst_reports_published_at', 'analyst_reports', ['published_at'])
    op.execute("UPDATE analyst_reports SET published_at = updated_at WHERE status = 'published'")
    _set_search_function(_VECTOR_WITH_TITLE)


def downgrade() -> None:
    _set_search_function(_VECTOR_ORIGINAL)
    op.drop_index('ix_analyst_reports_published_at', 'analyst_reports')
    op.drop_column('analyst_reports', 'published_at')
