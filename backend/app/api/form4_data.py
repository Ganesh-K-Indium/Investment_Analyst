"""
Form 4 insider transactions already ingested into Postgres (table form4_transactions), shown read-only in Documents > Market data.

GET /form4-data                       one entry per issuer ticker: transactions, insiders, latest date, bought and sold value
GET /form4-data/{ticker}/rows         that ticker's transactions, newest first (offset, limit)
"""
import re

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import get_current_user
from app.database.connection import get_db_session
from app.database.models import Form4Transaction as T, User

router = APIRouter(prefix="/form4-data", tags=["Data sources"])
TICKER = re.compile(r"^[A-Za-z0-9.\-]{1,12}$")
REAL = T.has_common_stock.is_(True)                     # dummy rows only mark filings with no common stock


@router.get("")
async def overview(db: AsyncSession = Depends(get_db_session), _: User = Depends(get_current_user)):
    bought = func.coalesce(func.sum(case((T.transaction_acquired_disposed_code == "A", T.transaction_value), else_=0)), 0)
    sold = func.coalesce(func.sum(case((T.transaction_acquired_disposed_code == "D", T.transaction_value), else_=0)), 0)
    q = (select(T.issuer_symbol, func.max(T.issuer_name), func.count(), func.count(func.distinct(T.rpt_owner_name)), func.max(T.transaction_date), bought, sold)
         .where(REAL).group_by(T.issuer_symbol).order_by(T.issuer_symbol))
    rows = (await db.execute(q)).all()
    return {"tickers": [{"ticker": r[0], "name": r[1], "transactions": r[2], "insiders": r[3], "latest": r[4].isoformat() if r[4] else None,
                         "acquired_value": float(r[5] or 0), "disposed_value": float(r[6] or 0)} for r in rows]}


@router.get("/{ticker}/rows")
async def rows(ticker: str, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200),
               db: AsyncSession = Depends(get_db_session), _: User = Depends(get_current_user)):
    if not TICKER.match(ticker):
        raise HTTPException(404, "Ticker not found")
    where = (REAL, T.issuer_symbol == ticker.upper())
    total = (await db.execute(select(func.count()).select_from(T).where(*where))).scalar() or 0
    q = (select(T).where(*where).order_by(T.transaction_date.desc().nullslast(), T.id.desc()).offset(offset).limit(limit))
    out = [[r.transaction_date.isoformat() if r.transaction_date else "", r.rpt_owner_name or "", r.rpt_owner_title or "", r.transaction_code or "",
            r.transaction_acquired_disposed_code or "", "" if r.transaction_shares is None else f"{r.transaction_shares:,.0f}",
            "" if r.transaction_price_per_share is None else f"{r.transaction_price_per_share:,.2f}",
            "" if r.transaction_value is None else f"{r.transaction_value:,.0f}", r.security_title or "", r.accession_number]
           for r in (await db.execute(q)).scalars()]
    return {"columns": ["date", "insider", "title", "code", "A/D", "shares", "price", "value", "security", "accession"], "numeric": ["shares", "price", "value"], "rows": out, "total": total}
