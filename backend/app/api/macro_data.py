"""
Macro series the app keeps locally (FRED and BLS, written by ingestion/ingest_macro_data.py), shown read-only on the Data Sources page.

GET /macro-data                          every series: name, source, frequency, unit, rows, date range, latest value; and when it last synced
GET /macro-data/{key}/rows?offset&limit  its rows, newest first
"""
import csv
import json
import re
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth.deps import get_current_user
from app.core.paths import MACRO_DIR
from app.database.models import User
from app.utils.macro_utils import SERIES_DISPLAY_NAMES

router = APIRouter(prefix="/macro-data", tags=["Data sources"])
KEY = re.compile(r"^[a-z0-9_]{1,30}$")


def _meta() -> Dict[str, Any]:
    try:
        return json.loads((MACRO_DIR / "metadata.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _read(key: str) -> List[List[str]]:
    path = MACRO_DIR / f"{key}.csv"
    if not KEY.match(key) or not path.is_file():
        raise HTTPException(404, "Series not found")
    with path.open(newline="", encoding="utf-8") as f:
        return [r for r in csv.reader(f)][1:]


@router.get("")
async def overview(_: User = Depends(get_current_user)):
    meta, out = _meta(), []
    for path in sorted(MACRO_DIR.glob("*.csv")) if MACRO_DIR.exists() else []:
        key = path.stem
        rows = _read(key)
        info = (meta.get("series_ids") or {}).get(key.upper(), {})
        out.append({"key": key, "name": SERIES_DISPLAY_NAMES.get(key.upper(), key.upper()), "series_id": info.get("series_id"), "source": info.get("source"),
                    "frequency": info.get("frequency"), "unit": info.get("unit"), "rows": len(rows), "file": path.name,
                    "first_date": rows[0][0] if rows else None, "last_date": rows[-1][0] if rows else None, "latest_value": rows[-1][1] if rows else None})
    return {"last_sync": meta.get("last_sync"), "source": meta.get("source"), "series": out}


@router.get("/{key}/rows")
async def rows(key: str, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200), _: User = Depends(get_current_user)):
    data = _read(key)[::-1]
    return {"columns": ["date", "value"], "numeric": ["value"], "rows": data[offset:offset + limit], "total": len(data)}
