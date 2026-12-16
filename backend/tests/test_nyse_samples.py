"""NYSE sample-files showcase (removable together with app/services/nyse_samples.py)."""
import asyncio
import json

import httpx
import pytest

from app.services import nyse_samples as nyse

SAMPLE = ("A|00846U101|132.86|135.49|132.80|133.19|0.27|3440000000|07/01/2026|0.00|0|0.00|0|N\n"
          "AA|013872106|47.47|48.00|46.08|47.45|-4.60|19442000000|07/01/2026|0.00|0|0.00|0|N\n"
          "bad line\n")


REAL = httpx.AsyncClient


@pytest.fixture(autouse=True)
def _empty_save_dir(monkeypatch, tmp_path):
    monkeypatch.setattr(nyse, "SAVE_DIR", tmp_path / "nyse")      # never read or write the real saved files


def _mock(monkeypatch, handler):
    real = REAL
    monkeypatch.setattr(nyse.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))


def test_parse_skips_bad_lines_and_types_numbers():
    rows = nyse.parse(SAMPLE)
    assert [r["symbol"] for r in rows] == ["A", "AA"] and rows[0]["close"] == 133.19 and rows[1]["net_change"] == -4.6


def test_fetch_ranks_filters_and_rejects_bad_input(monkeypatch):
    seen = []
    _mock(monkeypatch, lambda req: (seen.append(str(req.url)), httpx.Response(200, content=SAMPLE.encode()))[1])
    top = json.loads(asyncio.run(nyse.fetch_close("nyse", "2026-07-01", sort_by="volume", top=1)))
    assert top["returned"][0]["symbol"] == "AA" and seen[0].endswith("EQY_US_NYSE_SUM_CLOSE_20260701.txt")
    one = json.loads(asyncio.run(nyse.fetch_close("NYSE", "20260701", symbol="a")))
    assert one["returned"][0]["symbol"] == "A"
    for bad in (dict(exchange="../x", date="20260701"), dict(exchange="NYSE", date="2026/07"), dict(exchange="NYSE", date="20260701", sort_by="x"),
                dict(exchange="NYSE", date="20260701", symbol="ZZZZ")):
        with pytest.raises(nyse.NyseError):
            asyncio.run(nyse.fetch_close(**bad))


def test_missing_file_and_size_cap(monkeypatch):
    _mock(monkeypatch, lambda req: httpx.Response(404))
    with pytest.raises(nyse.NyseError, match="no such"):
        asyncio.run(nyse.fetch_close("NYSE", "20200101"))
    _mock(monkeypatch, lambda req: httpx.Response(200, content=b"x" * (nyse.MAX_BYTES + 1)))
    with pytest.raises(nyse.NyseError, match="larger"):
        asyncio.run(nyse.fetch_close("NYSE", "20260701"))


def test_switch_off(monkeypatch):
    monkeypatch.setenv("NYSE_SAMPLES_ENABLED", "false")
    assert not nyse.enabled()


def test_download_saves_csv_and_agent_reads_it_offline(monkeypatch, tmp_path):
    monkeypatch.setattr(nyse, "SAVE_DIR", tmp_path / "nyse")
    _mock(monkeypatch, lambda req: httpx.Response(200, content=SAMPLE.encode()))
    info = asyncio.run(nyse.download("NYSE", "20260701"))
    assert info["rows"] == 2 and info["exchange"] == "NYSE" and nyse.saved()[0]["file"] == "nyse_close_nyse_20260701.csv"
    _mock(monkeypatch, lambda req: httpx.Response(500))                      # network now fails: the saved copy answers
    out = json.loads(asyncio.run(nyse.fetch_close("NYSE", "20260701", top=1)))
    assert out["returned"][0]["symbol"] == "AA" and out["source"].startswith("saved copy")
    assert not nyse.delete_saved("../../etc/passwd") and nyse.delete_saved("nyse_close_nyse_20260701.csv") and nyse.saved() == []


def test_api_overview_download_delete(monkeypatch, tmp_path):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from app.api import nyse_samples as api
    from app.auth.deps import get_current_user
    monkeypatch.setattr(nyse, "SAVE_DIR", tmp_path / "nyse")
    _mock(monkeypatch, lambda req: httpx.Response(200, content=SAMPLE.encode()))
    app = FastAPI()
    app.include_router(api.router)
    app.dependency_overrides[get_current_user] = lambda: object()
    c = TestClient(app)
    assert c.post("/nyse-samples/download", json={"exchange": "NYSE", "date": "20260701"}).status_code == 201
    assert c.post("/nyse-samples/download", json={"exchange": "BAD", "date": "20260701"}).status_code == 422
    assert [s["rows"] for s in c.get("/nyse-samples").json()["saved"]] == [2]
    assert c.delete("/nyse-samples/nyse_close_nyse_20260701.csv").status_code == 204
    assert c.delete("/nyse-samples/nyse_close_nyse_20260701.csv").status_code == 404
