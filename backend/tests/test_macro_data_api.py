"""Read-only macro series API (Documents > Market data)."""
import json

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import macro_data as api
from app.auth.deps import get_current_user


def _client(monkeypatch, tmp_path):
    (tmp_path / "cpi.csv").write_text("date,value\n2026-01-01,1.0\n2026-02-01,2.0\n2026-03-01,3.0\n")
    (tmp_path / "metadata.json").write_text(json.dumps({"last_sync": "2026-11-23T00:00:00+00:00", "source": "FRED API",
                                                        "series_ids": {"CPI": {"series_id": "CPIAUCSL", "frequency": "monthly", "unit": "Index", "source": "FRED"}}}))
    monkeypatch.setattr(api, "MACRO_DIR", tmp_path)
    app = FastAPI()
    app.include_router(api.router)
    app.dependency_overrides[get_current_user] = lambda: object()
    return TestClient(app)


def test_overview_and_rows_newest_first(monkeypatch, tmp_path):
    c = _client(monkeypatch, tmp_path)
    s = c.get("/macro-data").json()["series"][0]
    assert (s["key"], s["rows"], s["first_date"], s["last_date"], s["latest_value"], s["series_id"]) == ("cpi", 3, "2026-01-01", "2026-03-01", "3.0", "CPIAUCSL")
    page = c.get("/macro-data/cpi/rows?offset=1&limit=1").json()
    assert page == {"columns": ["date", "value"], "numeric": ["value"], "rows": [["2026-02-01", "2.0"]], "total": 3}


def test_rows_reject_unknown_and_path_like_keys(monkeypatch, tmp_path):
    c = _client(monkeypatch, tmp_path)
    assert c.get("/macro-data/nope/rows").status_code == 404
    assert c.get("/macro-data/..%2Fmetadata/rows").status_code == 404
