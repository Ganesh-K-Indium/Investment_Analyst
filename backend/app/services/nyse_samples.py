"""
NYSE Historical Data Samples: a self-contained SHOWCASE of pulling a third-party file feed into A(i)LPHA.

Reads the public, keyless "TAQ CLOSING PRICES" sample files from ftp.nyse.com on demand (pipe-delimited, one row per symbol). Nothing is
stored: each call downloads one small file, filters it and returns a few rows. Sample data only; it is not live and not for decisions.

To remove the showcase: delete this file and quant/.../data_sources_agent/nyse_tool.py, and drop the `nyse_tool` import in that
agent's langgraph_agent.py (and the NYSE line in app/services/stock_agent.py). To switch it off without deleting: NYSE_SAMPLES_ENABLED=false.
"""
import csv
import datetime as dt
import json
import os
import re
from typing import Any, Dict, List, Optional

import httpx

from app.core.paths import DATA_DIR

BASE = "https://ftp.nyse.com/Historical%20Data%20Samples/TAQ%20CLOSING%20PRICES/"
EXCHANGES = ("NYSE", "AMEX", "ARCA", "NATIONAL", "CHICAGO")      # allow-list: the file name is built from these, never from free text
MAX_BYTES = 8_000_000                                              # the sample files are 0.5-3 MB
MAX_ROWS = 25
TIMEOUT = 25
FILE_RE = re.compile(r"EQY_US_([A-Z]+)_SUM_CLOSE_(\d{8})\.txt")
DATE_RE = re.compile(r"^\d{8}$")
COLUMNS = ("symbol", "cusip", "open", "high", "low", "close", "net_change", "volume", "last_trade_date",
           "closing_bid", "closing_bid_size", "closing_ask", "closing_ask_size", "primary_listing_market")   # as named in NYSE's .xml version
NUMERIC = {"open", "high", "low", "close", "net_change", "volume"}
SAVE_DIR = DATA_DIR / "nyse_samples"                              # downloaded files, kept as CSV like the macro series
DEMO_SET = (("NYSE", "20260701"), ("AMEX", "20260701"), ("ARCA", "20260701"))   # what "Download demo set" fetches
SORTS = ("volume", "close", "net_change", "symbol")
NOTE = ("NYSE historical SAMPLE file, shown exactly as published (volume is NYSE's raw Trade_Volume field). Static sample data, "
        "not live and not suitable for trading decisions.")


def enabled() -> bool:
    return os.environ.get("NYSE_SAMPLES_ENABLED", "true").strip().lower() not in ("0", "false", "no", "off")


class NyseError(Exception):
    pass


async def _get(url: str, limit: int) -> bytes:
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False) as c:
            async with c.stream("GET", url, headers={"User-Agent": "investment-analyst/1.0"}) as r:
                if r.status_code == 404:
                    raise NyseError("NYSE has no such sample file. Use list_files to see what exists.")
                if r.status_code >= 400:
                    raise NyseError(f"The NYSE site answered {r.status_code}.")
                buf = bytearray()
                async for chunk in r.aiter_bytes():
                    buf += chunk
                    if len(buf) > limit:
                        raise NyseError("That file is larger than this showcase allows.")
                return bytes(buf)
    except httpx.HTTPError as e:
        raise NyseError(f"Could not reach the NYSE site: {type(e).__name__}.")


async def list_files() -> str:
    """Available closing-price sample files: [{exchange, date YYYYMMDD}]."""
    html = (await _get(BASE, 300_000)).decode("latin-1")
    found = sorted({(m.group(1), m.group(2)) for m in FILE_RE.finditer(html)})
    return json.dumps({"files": [{"exchange": e, "date": d} for e, d in found], "note": NOTE})


def _num(v: str) -> Any:
    try:
        return float(v)
    except ValueError:
        return v


def parse(text: str) -> List[Dict[str, Any]]:
    rows = []
    for line in text.splitlines():
        p = line.rstrip("\r\n").split("|")
        if len(p) < len(COLUMNS):
            continue
        row = dict(zip(COLUMNS, (x.strip() for x in p)))
        for k in NUMERIC:
            row[k] = _num(row[k])
        rows.append({k: row[k] for k in COLUMNS[:9] + ("primary_listing_market",)})
    return rows


def _check(exchange: str, date: str) -> tuple:
    exchange = (exchange or "").upper()
    if exchange not in EXCHANGES:
        raise NyseError(f"exchange must be one of {', '.join(EXCHANGES)}.")
    date = (date or "").replace("-", "")
    if not DATE_RE.match(date):
        raise NyseError("date must be YYYYMMDD or YYYY-MM-DD.")
    return exchange, date


def _csv_path(exchange: str, date: str):
    return SAVE_DIR / f"nyse_close_{exchange.lower()}_{date}.csv"


async def download(exchange: str, date: str) -> Dict[str, Any]:
    """Download one sample file and keep it as a CSV (atomic write). Returns its summary."""
    exchange, date = _check(exchange, date)
    rows = parse((await _get(f"{BASE}EQY_US_{exchange}_SUM_CLOSE_{date}.txt", MAX_BYTES)).decode("latin-1"))
    if not rows:
        raise NyseError("The file had no readable rows.")
    SAVE_DIR.mkdir(parents=True, exist_ok=True)
    path = _csv_path(exchange, date)
    tmp = path.with_suffix(".csv.tmp")
    with tmp.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    tmp.replace(path)
    return _summary(path)


def _summary(path) -> Dict[str, Any]:
    m = re.match(r"nyse_close_([a-z]+)_(\d{8})\.csv$", path.name)
    with path.open(encoding="utf-8") as f:
        n = max(sum(1 for _ in f) - 1, 0)
    st = path.stat()
    return {"file": path.name, "exchange": m.group(1).upper() if m else "", "date": m.group(2) if m else "", "rows": n, "size_kb": round(st.st_size / 1024),
            "downloaded_at": dt.datetime.fromtimestamp(st.st_mtime, dt.timezone.utc).isoformat()}


def saved() -> List[Dict[str, Any]]:
    return [_summary(p) for p in sorted(SAVE_DIR.glob("nyse_close_*.csv"))] if SAVE_DIR.exists() else []


def delete_saved(file: str) -> bool:
    path = SAVE_DIR / file
    if not re.match(r"^nyse_close_[a-z]+_\d{8}\.csv$", file) or not path.is_file():      # file names only, never paths
        return False
    path.unlink()
    return True


def _read_saved(path) -> List[Dict[str, Any]]:
    with path.open(newline="", encoding="utf-8") as f:
        return [{k: (_num(v) if k in NUMERIC else v) for k, v in r.items()} for r in csv.DictReader(f)]


def _fmt(col: str, v: str) -> str:
    """Display form for the row viewer: volume as a whole number with separators, prices with 2 to 4 decimals (so a column lines up)."""
    try:
        x = float(v)
    except ValueError:
        return v
    if col == "volume":
        return f"{x:,.0f}"
    t = f"{x:.4f}".rstrip("0")
    return t + "0" * (2 - len(t.split(".")[1])) if "." in t else t


def saved_rows(file: str, offset: int, limit: int) -> Optional[Dict[str, Any]]:
    path = SAVE_DIR / file
    if not re.match(r"^nyse_close_[a-z]+_\d{8}\.csv$", file) or not path.is_file():
        return None
    with path.open(newline="", encoding="utf-8") as f:
        r = csv.reader(f)
        cols = next(r, [])
        data = list(r)[offset:offset + limit]
        total = max(sum(1 for _ in path.open(encoding="utf-8")) - 1, 0)
    rows = [[_fmt(c, v) if c in NUMERIC else v for c, v in zip(cols, row)] for row in data]
    return {"columns": cols, "numeric": [c for c in cols if c in NUMERIC], "rows": rows, "total": total}


async def fetch_close(exchange: str, date: str, symbol: Optional[str] = None, sort_by: str = "volume", top: int = 10) -> str:
    exchange, date = _check(exchange, date)
    if sort_by not in SORTS:
        raise NyseError(f"sort_by must be one of {', '.join(SORTS)}.")
    name, path = f"EQY_US_{exchange}_SUM_CLOSE_{date}.txt", _csv_path(exchange, date)
    if path.is_file():                                              # saved from Data Sources: no network needed
        rows, origin = _read_saved(path), f"saved copy of NYSE sample file {name}"
    else:
        rows, origin = parse((await _get(BASE + name, MAX_BYTES)).decode("latin-1")), f"NYSE sample file {name}"
    if not rows:
        raise NyseError("The file had no readable rows.")
    total = len(rows)
    if symbol:
        want = symbol.strip().upper()
        rows = [r for r in rows if r["symbol"].upper() == want]
        if not rows:
            raise NyseError(f"{want} is not in {name}.")
    else:
        rows.sort(key=lambda r: (str(r[sort_by]).upper() if sort_by == "symbol" else -(r[sort_by] if isinstance(r[sort_by], float) else 0)))
    top = max(1, min(int(top or 10), MAX_ROWS))
    return json.dumps({"source": origin, "rows_in_file": total, "returned": rows[:top], "note": NOTE})
