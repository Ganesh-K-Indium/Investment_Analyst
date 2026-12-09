"""
NYSE sample-files showcase for the Data Sources Agent (see app/services/nyse_samples.py). Self-contained and optional.

To remove: delete this file and the `nyse_tool` lines in langgraph_agent.py. To switch off: NYSE_SAMPLES_ENABLED=false (then NYSE_TOOLS and
NYSE_PROMPT are empty and the agent behaves exactly as before).
"""
from langchain_core.tools import tool

from app.services import nyse_samples as nyse, user_mcp


@tool
async def nyse_sample_files(action: str = "list", exchange: str = "NYSE", date: str = "", symbol: str = "", sort_by: str = "volume", top: int = 10) -> str:
    """NYSE historical SAMPLE closing prices (public files, no connection or key needed; static sample data).
    action="list": which exchange/date files exist. action="close": read one file; give `exchange` (NYSE, AMEX, ARCA, NATIONAL, CHICAGO) and
    `date` (YYYYMMDD), then either `symbol` for one ticker, or `sort_by` (volume, close, net_change, symbol) and `top` for a ranked list."""
    try:
        if action == "list":
            out = await nyse.list_files()
        elif action == "close":
            out = await nyse.fetch_close(exchange, date, symbol or None, sort_by, top)
        else:
            return 'action must be "list" or "close".'
    except nyse.NyseError as e:
        return f"The NYSE sample data could not answer: {e}"
    return user_mcp.quote_result("NYSE samples", action, out)


NYSE_TOOLS = [nyse_sample_files] if nyse.enabled() else []
NYSE_PROMPT = ("""

NYSE SAMPLES: separately from the user's connected sources, nyse_sample_files reads NYSE's public historical sample closing prices with no
connection needed. Use it when the user asks for NYSE sample / historical closing-price files. Call it with action="list" first if you do not
know which exchange/date files exist. Always say the data is a static NYSE sample, with the file's date.""" if nyse.enabled() else "")
