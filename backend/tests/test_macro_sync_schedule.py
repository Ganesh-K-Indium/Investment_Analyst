"""The macro refresh follows the data's age, so API restarts cannot postpone it forever."""
import asyncio
import datetime as dt
import json

from app import main


def _meta(tmp_path, monkeypatch, last_sync):
    (tmp_path / "metadata.json").write_text(json.dumps({"last_sync": last_sync}) if last_sync else "not json")
    monkeypatch.setattr(main, "MACRO_DIR", tmp_path)


def test_age_is_read_from_metadata_and_unreadable_means_never(monkeypatch, tmp_path):
    _meta(tmp_path, monkeypatch, (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=5)).isoformat())
    assert 4.9 * 3600 < main._macro_age_seconds() < 5.1 * 3600
    _meta(tmp_path, monkeypatch, None)
    assert main._macro_age_seconds() is None


def test_loop_refreshes_stale_data_once_then_waits_and_skips_fresh_data(monkeypatch, tmp_path):
    calls = []

    async def fake():
        calls.append(1)
    monkeypatch.setattr(main, "run_ingestion", fake)
    monkeypatch.setattr(main, "MACRO_CHECK_SECONDS", 0.01)

    async def run_for(sec):
        t = asyncio.create_task(main._macro_sync_loop())
        await asyncio.sleep(sec)
        t.cancel()

    _meta(tmp_path, monkeypatch, (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=16)).isoformat())
    asyncio.run(run_for(0.15))
    assert len(calls) == 1                                  # stale: refreshed at once, and not again within the retry gap
    calls.clear()
    _meta(tmp_path, monkeypatch, dt.datetime.now(dt.timezone.utc).isoformat())
    asyncio.run(run_for(0.1))
    assert calls == []                                      # fresh: left alone
