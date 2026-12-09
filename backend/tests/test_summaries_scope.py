"""Summaries are per portfolio: another portfolio's (or a deleted one's) must not show up in this portfolio's Creation tab."""
import asyncio

import pytest

pytest.importorskip("aiosqlite")
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.database.models import AgentType, Base, ChatSession, ConsolidatedSummary, Portfolio
from app.services.chat import ChatService
from app.services.portfolio import PortfolioService

U = "7"


def _run(coro_fn):
    async def go():
        engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        async with engine.begin() as c:
            await c.run_sync(Base.metadata.create_all)
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            return await coro_fn(db)
    return asyncio.run(go())


async def _seed(db):
    a, b = Portfolio(user_id=U, name="A", company_names=["X"]), Portfolio(user_id=U, name="B", company_names=["Y"])
    db.add_all([a, b])
    await db.flush()
    db.add_all([ChatSession(session_id="a1", user_id=U, portfolio_id=a.id, agent_type=AgentType.RAG, summary="sum A"),
                ChatSession(session_id="b1", user_id=U, portfolio_id=b.id, agent_type=AgentType.RAG, summary="sum B"),
                ConsolidatedSummary(user_id=U, session_ids=["a1"], detected_type="rag", title="cons A", summary="x", sessions_included=1),
                ConsolidatedSummary(user_id=U, session_ids=["b1"], detected_type="rag", title="cons B", summary="y", sessions_included=1),
                ConsolidatedSummary(user_id=U, session_ids=["gone-1"], detected_type="rag", title="orphan", summary="z", sessions_included=1)])
    await db.commit()
    return a, b


def test_list_is_scoped_to_the_portfolio_and_hides_orphans():
    async def go(db):
        a, b = await _seed(db)
        only_a = await ChatService.get_user_summaries_by_agent(db, U, a.id)
        everything = await ChatService.get_user_summaries_by_agent(db, U)
        return [i["summary"] for i in only_a["rag"]], [i["title"] for i in only_a["rag"]], sorted(i["title"] or "" for i in everything["rag"])
    sums, titles, every = _run(go)
    assert sums == ["sum A", "x"] and "cons B" not in titles and "orphan" not in titles
    assert "orphan" not in every and "cons A" in every and "cons B" in every           # unscoped: all live ones, never the orphan


def test_deleting_a_portfolio_removes_its_consolidated_summaries_only():
    async def go(db):
        a, b = await _seed(db)
        db.add(ConsolidatedSummary(user_id=U, session_ids=["a1", "b1"], detected_type="rag", title="spans both", summary="s", sessions_included=2))
        await db.commit()
        assert await PortfolioService.delete_portfolio(db, a.id)
        return sorted((await db.execute(select(ConsolidatedSummary.title))).scalars().all())
    left = _run(go)
    assert "cons A" not in left and "cons B" in left and "spans both" in left            # a summary also drawing on B's chats is kept
