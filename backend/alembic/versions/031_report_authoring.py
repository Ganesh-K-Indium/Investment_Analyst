"""Report authoring: report title, version history, email send log

Revision ID: 031_report_authoring
Revises: 030_refresh_tokens
Create Date: 2026-11-30
"""
from alembic import op
import sqlalchemy as sa

revision = '031_report_authoring'
down_revision = '030_refresh_tokens'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('analyst_reports', sa.Column('title', sa.String(), nullable=True))

    op.create_table(
        'analyst_report_versions',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('report_id', sa.Integer(), sa.ForeignKey('analyst_reports.id', ondelete='CASCADE'), nullable=False),
        sa.Column('title', sa.String(), nullable=True),
        sa.Column('content_html', sa.Text(), nullable=True),
        sa.Column('word_count', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_analyst_report_versions_report_id', 'analyst_report_versions', ['report_id'])
    op.create_index('ix_analyst_report_versions_created_at', 'analyst_report_versions', ['created_at'])

    op.create_table(
        'report_email_log',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('report_id', sa.Integer(), sa.ForeignKey('analyst_reports.id', ondelete='CASCADE'), nullable=False),
        sa.Column('user_id', sa.String(), nullable=False),
        sa.Column('recipients', sa.JSON(), nullable=True),
        sa.Column('subject', sa.String(), nullable=True),
        sa.Column('status', sa.String(), nullable=True),
        sa.Column('error', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_report_email_log_report_id', 'report_email_log', ['report_id'])
    op.create_index('ix_report_email_log_user_id', 'report_email_log', ['user_id'])
    op.create_index('ix_report_email_log_created_at', 'report_email_log', ['created_at'])


def downgrade() -> None:
    op.drop_index('ix_report_email_log_created_at', 'report_email_log')
    op.drop_index('ix_report_email_log_user_id', 'report_email_log')
    op.drop_index('ix_report_email_log_report_id', 'report_email_log')
    op.drop_table('report_email_log')
    op.drop_index('ix_analyst_report_versions_created_at', 'analyst_report_versions')
    op.drop_index('ix_analyst_report_versions_report_id', 'analyst_report_versions')
    op.drop_table('analyst_report_versions')
    op.drop_column('analyst_reports', 'title')
