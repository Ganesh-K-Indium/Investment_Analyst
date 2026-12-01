"""
Ticker Finder Agent - LangGraph Implementation
Finds stock ticker symbols from company names: a local lookup first, a Yahoo Finance search only for names it doesn't know.

Its tools only accept company names, so it can't wander off into the user's wider request (charts, analysis): that is the
specialist agents' job, and the supervisor hands the request on once the tickers are known.
"""
from langchain_community.tools import TavilySearchResults
from langchain.agents import create_agent
from langchain_core.tools import tool
import warnings
from langchain_core._api import LangChainDeprecationWarning

from app.services.quant_runtime import RoleChatModel
from app.utils.company_mapping import get_ticker

warnings.filterwarnings("ignore", category=LangChainDeprecationWarning)

_yahoo_search = None


def _search():
    global _yahoo_search
    if _yahoo_search is None:
        _yahoo_search = TavilySearchResults(
            max_results=5, search_depth="advanced", include_answer=True, include_raw_content=False,
            include_images=False, include_domains=["finance.yahoo.com"],
        )
    return _yahoo_search


@tool
def lookup_tickers(company_names: list[str]) -> dict:
    """Look up the stock tickers of well-known companies instantly from the built-in list. Pass every company named in
    the request, e.g. ["Google", "Meta", "Apple"]. Returns {company: ticker}; an empty ticker means "not in the list"."""
    return {name: (get_ticker(name) or "").upper() for name in company_names}


@tool
async def search_ticker_on_yahoo(company_name: str) -> str:
    """Search Yahoo Finance for ONE company's ticker. Use only for a company that lookup_tickers did not know.
    Takes a company name only, e.g. "Sanofi"."""
    return str(await _search().ainvoke({"query": f"site:finance.yahoo.com {company_name.strip()[:80]} stock ticker"}))


SYSTEM_PROMPT = """You are a ticker finder. Your ONLY job is to turn the company names in the latest user request into stock tickers.

HOW:
1. Call lookup_tickers once with every company named in the request.
2. Only for a company it returned no ticker for, call search_ticker_on_yahoo with that company's name.
3. Reply with the tickers, comma-separated, in the order the companies were named (e.g. "GOOGL, META, AAPL"), and nothing else.

STRICT LIMITS:
- The rest of the request (charts, SMA, indicators, prices, comparisons, analysis) is NOT your job. Another agent does it
  right after you. Never attempt it, never comment on it, never say you can or cannot do it.
- Prefer US-listed primary listings; keep an exchange suffix when one is asked for (e.g. "0700.HK").
- A request naming several companies ("A and B", "A vs B", "A, B and C") gets one ticker per company.
- Only for a company you genuinely cannot identify, append "TICKER_NOT_FOUND: <company>"."""


async def create_ticker_finder_agent(checkpointer=None):
    """Create the Ticker Finder sub-agent."""
    return create_agent(
        model=RoleChatModel(role="quant_agent"),
        tools=[lookup_tickers, search_ticker_on_yahoo],
        name="ticker_finder_agent",
        system_prompt=SYSTEM_PROMPT,
        checkpointer=checkpointer,
    )
