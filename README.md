<div align="center">

# Investment Analyst

**AI research for investment teams. Ask questions of SEC filings and your own documents, run live quant analysis, and keep every answer traceable to its source.**

![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C?logo=langchain&logoColor=white)
![Qdrant](https://img.shields.io/badge/Qdrant-DC244C?logo=qdrant&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)

</div>

---

## Contents

[Overview](#overview) ·
[Features](#features) ·
[Architecture](#architecture) ·
[Quick start](#quick-start) ·
[Adding or updating a library](#adding-or-updating-a-library) ·
[Configuration](#configuration) ·
[Running in production](#running-in-production) ·
[Testing](#testing) ·
[Project structure](#project-structure) ·
[Troubleshooting](#troubleshooting) ·
[Documentation](#documentation)

---

## Overview

Investment Analyst puts three systems behind one FastAPI backend:

| | |
|---|---|
| **Document-grounded research** | Answers drawn from SEC filings (10-K, 10-Q, 8-K, 20-F, 6-K) and from files your team uploads, using hybrid search, re-ranking and a check that figures in the answer match the evidence. |
| **A quant agent team** | A LangGraph supervisor routes each question to specialists for market data, technicals, ratings, options, your databases, your data providers and your own MCP tools. |
| **A review-first document pipeline** | Uploaded files are read, checked, held for a person to approve, and only then made searchable. |

Backend and web UI live together in this repository (`backend/` and `frontend/`), versioned, tested and started together.

---

## Features

### Research

| Feature | What you get |
|---|---|
| **RAG over SEC filings** | Filing-type-aware retrieval (a "latest quarter" question goes to 10-Qs, an "annual report" question searches 10-K and 20-F together), fiscal-calendar-aware periods, hybrid dense + BM25 search, and guardrails when a comparison spans mismatched fiscal calendars. |
| **ALPHA framework** | A five-part equity report per ticker: Alignment (insider activity), Liquidity, Performance, Horizon and Action. Each pillar is scored from −2 to +2 with its own verdict and fact-checked against its sources (revised once if a figure is unsupported; anything unconfirmed is shown). The overall stance is computed from the pillar scores, Action is written from live market data, and a pillar that cannot be completed is reported as missing rather than guessed. |
| **Scenario framework** | Bull, base and bear cases generated on the same retrieval pipeline. |
| **Macro framework** | FRED and BLS series (GDP, CPI, PCE, PPI, Fed Funds, the Treasury yield curve, unemployment and participation), refreshed daily. |
| **Insider trading advisory** | Form 4 filings scored by role and dollar value into a plain-language recommendation. |
| **Custom frameworks** | Users define their own repeatable way of analysing a company, and the router can pick it. |
| **Verified answers** | Figures and units in an answer are checked against its sources, and citations open the filing page or document they came from. |

### Quant agents

| Agent | What it does |
|---|---|
| Ticker finder | Turns company names into ticker symbols. |
| Stock information | Prices, history, news, statements, holders, recommendations and projections, from the Yahoo Finance MCP server. |
| Technical analysis | SMA, RSI, MACD, Bollinger bands, volume and support/resistance, with chart summaries. |
| Research | Web research, analyst ratings, sentiment and bull/base/bear scenarios. |
| Options intelligence | Deterministic chain analytics: put/call ratio, strike concentration, IV skew, unusual volume and long-dated positioning. |
| Postgres | Read-only queries against a PostgreSQL database you connect. |
| Documents | Searches your approved uploaded documents. |
| Data Sources | Quotes, prices, profiles, statements and news from Alpha Vantage, Polygon.io, Finnhub, Twelve Data, Financial Modeling Prep, or your own API. |
| Your Tools | Calls remote MCP servers you connect. Tools that change things stay blocked unless you allow actions. |

### Your own content

| Feature | What you get |
|---|---|
| **My documents** | Upload PDFs, scans, photos, Excel/CSV, Word, PowerPoint, HTML or text. Each file is read, checked with finance arithmetic, and **held until you approve it**. Only then is it indexed. |
| **Import from a source** | Pull files from SharePoint, Google Drive, OneDrive, S3, Azure Blob, SFTP or Confluence into My documents, with the same review and approval. |
| **Document library and inspector** | Every ingested filing and upload opens beside its extracted text, tables and page data. |
| **Analyst notes** | Typed or handwritten notes, searchable alongside filings. Private unless shared, and shared notes stay out of your analysis until you switch them on. |
| **Bring your own models** | OpenAI, Anthropic, Gemini, Ollama or any OpenAI-compatible server, with per-user encrypted keys. |
| **Settings** | One schema for every option (models, retrieval, answers, modules, prompts, documents, quant), layered: code defaults, your deployment's defaults (`config.yaml`), then admin, user, portfolio and per request. Lean, Balanced and Thorough presets, and a Custom state when you change something they don't use. |

### Platform

Portfolio-scoped chat history with AI summaries, a report editor fed by a research clipboard (PDF export and email), a searchable repository for published reports, and Redis/Arq job queues so long analyses never block a request.

| Feature | What you get |
|---|---|
| **Report creation** | A rich-text editor in each portfolio's Creation tab. Drag or insert clips from research answers, charts, summaries and your own notes; select text to have AI improve, shorten, expand or bullet it (you review before it changes anything); paste images; outline and focus mode. Drafts save as you type, explicit saves keep restorable versions, and a report can be published to the repository, downloaded as PDF or emailed with the PDF attached. |
| **Analysis Dashboard** | Per portfolio: each holding's stance and pillar scores, what changed since the last run, alerts (new filings since the last analysis, downgrades, insider moves, stale or failed runs), live runs with cancel, and the full searchable history with retry, pin, tags and run comparison. Across portfolios: a review inbox, stance changes this week and a stance timeline per company. |
| **Automatic re-runs** | ALPHA on a timetable or when a new filing arrives. Every schedule starts switched off and runs only once its owner turns it on; runs are skipped while the monthly budget is used up. Administrators can disable them with `analysis_schedules_allowed`. |
| **Spend tracking** | Tokens and estimated cost for every model call and embedding, for any provider, including document reading and SEC ingestion, per run, per portfolio and per month. Models with no known price are counted in tokens and marked unpriced; set your own prices with `model_prices`. |

---

## Architecture

```mermaid
flowchart LR
    UI["Web UI<br/>frontend/ · React + Vite"] --> API["FastAPI<br/>auth · routes · live streams"]
    API --> JOBS["Redis + Arq workers<br/>interactive · batch"]
    API --> RAG["RAG graph<br/>LangGraph"]
    JOBS --> RAG
    JOBS --> QUANT["Quant supervisor<br/>LangGraph"]
    QUANT --> MCP["MCP servers<br/>stock · technical · research · options · postgres"]
    RAG --> QDR[("Qdrant")]
    API --> PG[("PostgreSQL")]
    JOBS --> PG
    EDGAR["SEC EDGAR · uploads"] --> ING["Ingestion and<br/>document reading"] --> QDR
```

| Process | What it does |
|---|---|
| **API** (`uvicorn app.main:app`) | HTTP routes, auth, uploads, document reading, settings. Hands chats and long analyses to the workers and relays their live progress to the browser. |
| **Interactive worker** (`python -m app.worker interactive`) | Chats and quick runs. Add more of these to serve more users at once. |
| **Batch worker** (`python -m app.worker batch`) | Multi-ticker ALPHA runs, kept apart so they never slow a chat. |
| **MCP servers** (`backend/quant/*_mcp`) | Market-data tools for the quant agents, on ports 8565–8568 and 8570. |
| **PostgreSQL · Redis · Qdrant** | Application data and agent checkpoints · job queues and live updates · vectors. |

How a request flows, the RAG graph, ingestion, the document pipeline, the quant agents, the data model, the full API reference and how to extend each part are in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

---

## Quick start

### Prerequisites

| Requirement | Notes |
|---|---|
| **Git** | One repository holds everything. |
| **Docker** with Docker Compose | Runs Postgres, Redis and Qdrant, or the whole stack. |
| **Python 3.11, 3.12 or 3.13** | For running the backend on your machine. Not needed for the all-Docker route. |
| **Node.js 20.19+** (22 LTS recommended) | For running the web UI on your machine. Not needed for the all-Docker route. |
| **Tesseract OCR** | Reads scans. `python scripts/dev.py ocr add tesseract` installs it (winget on Windows, Homebrew on macOS); on Linux, `sudo apt install tesseract-ocr`. Found automatically on Windows, so `TESSERACT_CMD` is only for unusual locations. Included in the Docker image. See [OCR engines](#ocr-engines). |
| **API keys** | **OpenAI** (required), **FRED** (macro data), **Google** (quant chart summaries). Optional: Tavily (web search), Anthropic, Gemini, Groq, Cohere, BLS, Cloudinary, an SMTP server (emailing reports). |

Works the same on **Windows, macOS and Linux**. Every pinned package installs from a pre-built wheel on Windows x64, Linux (x86-64 and ARM) and Apple-silicon Macs, so no compiler is needed. On an Intel Mac, PyMuPDF builds from source (install Xcode's command-line tools first), or use Docker.

```bash
git clone https://github.com/Ganesh-K-Indium/Investment_Analyst.git
cd Investment_Analyst
cp .env.example .env                                 # then fill in the keys (see Configuration)
```

### Option A: everything in Docker

```bash
docker compose --profile ui up -d --build
```

| URL | What |
|---|---|
| http://localhost:3000 | Web UI. Create an account on the sign-in page. |
| http://localhost:8000/docs | API documentation |
| http://localhost:8000/health | Health of the API, database and Redis |

This starts Postgres, Redis, Qdrant, the API (with the five MCP servers inside it), both workers and the UI. Leave out `--profile ui` to run the backend only. Data lives in Docker volumes and `./data`, so `docker compose down` and `up` keep everything. To use Qdrant Cloud or other managed services from the containers, set `COMPOSE_QDRANT_URL` (and `COMPOSE_DATABASE_URL`, `COMPOSE_REDIS_URL`) in `.env`.

### Option B: develop on your machine

One tool, `scripts/dev.py`, does the same thing on every OS. It needs nothing but Python. On Windows write `py scripts\dev.py` (or `python`) instead of `python3 scripts/dev.py`.

```bash
python3 scripts/dev.py setup     # virtualenv, pinned dependencies, Chromium for filings, .env, and the web UI's packages
                                 # now fill in .env (at least OPENAI_API_KEY)
python3 scripts/dev.py start     # Postgres/Redis/Qdrant (Docker), the 5 MCP servers, both workers, the API and the UI
```

| URL | What |
|---|---|
| http://localhost:5173 | Web UI. Create an account on the sign-in page. |
| http://localhost:8000/docs | API documentation |

`start` prints the API's log in the terminal and writes the others to `data/logs/dev/`; **Ctrl+C stops everything** within a few seconds (press it again to stop immediately). Useful options: `--reload` (restart the API, workers and MCP servers when their Python code changes; the web UI always updates live), `--no-ui`, `--no-workers`, `--no-mcp`, `--no-services` (you run Postgres, Redis and Qdrant yourself). The services are published on 5433 (Postgres, so it never clashes with a local one), 6379 and 6333, which is what `.env.example` points at.

| Command | Does |
|---|---|
| `dev.py status` | What is running, plus the configuration check (values in force, problems) |
| `dev.py stop` | Stop anything an earlier `start` left running (e.g. after its terminal was closed). `start` does this by itself too. |
| `dev.py services up` / `down` | Only Postgres, Redis and Qdrant |
| `dev.py mcp` | Only the five MCP servers (run the API from your IDE's debugger meanwhile) |
| `dev.py install` | Install the pinned dependencies again, e.g. after a `git pull` changed them |
| `dev.py lock` | Re-pin dependencies after editing `backend/pyproject.toml` (see [Adding or updating a library](#adding-or-updating-a-library)) |
| `dev.py ocr` / `dev.py ocr add ENGINE` | OCR status, or install an engine: `tesseract`, `rapidocr`, `paddleocr`, `doctr`, `all` (see [OCR engines](#ocr-engines)) |
| `dev.py test` | Run the test suite; extra arguments go to pytest, e.g. `dev.py test -k config` |
| `dev.py check` | Everything a change must pass: backend tests, then the web UI's lint, type check and build |
| `dev.py make-admin EMAIL` | Give an existing account the admin role. Nobody can pick admin at sign-up, so run this once after creating your own account. |
| `dev.py backfill-insights` | Fill the dashboard fields of runs made before the Analysis Dashboard existed and re-price stored usage. No model calls; safe to run again. Run once after upgrading. |
| `dev.py alpha-eval` | Live ALPHA check on real tickers (spends model budget): every pillar written, no unconfirmed figures, revenue matches the filings, stance stable across runs. Choose with `dev.py alpha-eval --tickers NVDA --runs 3`. |

<details>
<summary><b>Running each part by hand</b></summary>

From `backend/`, with the virtualenv activated (`source ../venv/bin/activate`, or `..\venv\Scripts\activate` on Windows):

```bash
python -m uvicorn app.main:app --reload --port 8000    # API (migrates the database on startup)
python -m app.worker interactive                       # chats and quick runs
python -m app.worker batch                             # multi-ticker ALPHA runs
python ../scripts/dev.py mcp                           # the five MCP servers
```

The web UI, from `frontend/`: `npm ci`, `cp .env.example .env`, `npm run dev` (http://localhost:5173).

</details>

Without the workers, chats still work (the API runs them itself) but background runs wait in the queue. Without the MCP servers, the quant agents that need them are left out.

### Load some data

```bash
cd backend
python scripts/ingest_ticker.py AAPL                              # pick filings interactively
python scripts/ingest_ticker.py AAPL --form-types 10-Q --limit 8
```

The CLI lists filings with a period column (`FY2024`, `2025Q3`, using the company's own fiscal calendar); select by row (`3`), range (`1-4`), period (`FY2024`) or `all`. Filings can also be fetched from the UI (Data Sources), and users upload their own documents under My documents. For many PDFs at once, `python -m ingestion.batch_ingest --manifest <file>` is resumable and retries failures with `--retry-failed`.

### OCR engines

Scanned pages and images are read on your machine first; only pages a local engine reads poorly go to a vision model (see the reading strategy in **Settings → Your documents**). **Tesseract** is the default and is all most setups need. Three stronger engines are optional, pinned like every other library, and installed with one command:

```bash
python scripts/dev.py ocr                    # what is installed, and whether each engine's models are downloaded
python scripts/dev.py ocr add tesseract      # Tesseract itself (winget on Windows, Homebrew on macOS; prints the command on Linux)
python scripts/dev.py ocr add rapidocr       # also paddleocr, doctr, or all; can be combined: ocr add rapidocr doctr
python scripts/dev.py setup --ocr rapidocr   # or choose engines during first-time setup
```

`ocr add` installs the exact versions from `backend/requirements-ocr/<engine>.txt`, downloads the engine's models and checks it on a sample page. Then restart the API and select the engine in **Settings → Your documents → Reading engines** (that screen can also download models and test an engine; packages are deliberately never installed from the web UI).

| Engine | Best for | Size | Runs on |
|---|---|---|---|
| Tesseract | Clean printed scans | ~30 MB | Everywhere |
| RapidOCR | A light step up from Tesseract on printed scans | ~60 MB + ~30 MB models | Everywhere |
| PaddleOCR | Difficult layouts | ~430 MB + ~130 MB models | Linux x86-64, Windows x64, Apple-silicon Macs |
| docTR | Printed pages and tables; needs more memory | ~630 MB + ~125 MB models | Linux, Windows x64, Apple-silicon Macs on macOS 14+ |

On Linux, docTR uses the CPU-only build of PyTorch, so no multi-gigabyte GPU libraries are downloaded.

**Docker.** Set the engines in `.env` and rebuild: `OCR_ENGINES="rapidocr doctr"` then `docker compose build`. Models download on first use into `data/docproc/models` (the mounted volume), so they survive rebuilds.

**Languages.** Tesseract reads English out of the box. For other languages, install the language data and set `TESSERACT_LANG` (e.g. `eng+deu+fra`):

| Where | How |
|---|---|
| macOS | `brew install tesseract-lang` (all languages) |
| Debian/Ubuntu | `sudo apt install tesseract-ocr-deu tesseract-ocr-fra` (one package per language) |
| Windows | Re-run the Tesseract installer and tick the languages under *Additional language data* |
| Docker | `TESSERACT_LANGS="deu fra"` in `.env`, then `docker compose build` |

**Offline servers.** Run `ocr add` on a connected machine, then copy `data/docproc/models` (or the folder `DOCPROC_MODELS_DIR` names) to the server. RapidOCR keeps its models inside its package folder instead; `dev.py ocr` shows each engine's path.

---

## Adding or updating a library

Dependencies are declared once, in **`backend/pyproject.toml`** (version ranges). `backend/requirements.txt` is generated from it with the exact version of every package for Python 3.11–3.13 on Linux, macOS and Windows, so every developer, the Docker image and the server install the same thing.

```bash
# 1. add the library to the dependencies list in backend/pyproject.toml, e.g.  "humanize>=4.0",
python3 scripts/dev.py lock       # 2. re-pin: only the new library (and anything it needs) is added; nothing else moves
python3 scripts/dev.py install    # 3. install it
# 4. commit pyproject.toml, uv.lock and requirements.txt together
```

| To | Run |
|---|---|
| Upgrade one library | `dev.py lock --upgrade-package <name>`, then `dev.py install` |
| Upgrade everything within the allowed ranges | `dev.py lock --upgrade`, then `dev.py install` and `dev.py test` |
| Remove a library | delete it from `pyproject.toml`, then `dev.py lock` |

Never edit `requirements.txt` or `uv.lock` by hand. `lock` installs the resolver it needs (`uv`) into the virtualenv by itself. Docker builds use the same `requirements.txt`.

**Web UI libraries** use npm from `frontend/`: `npm install <name>` (or `npm install -D <name>` for build tools) updates `package.json` and `package-lock.json`. Commit both; everyone else gets the exact versions with `npm ci` (which `dev.py setup` runs).

---

## Configuration

Settings come from four places. The first one that sets a value wins:

```
environment variables  >  .env  >  config.yaml  >  built-in defaults
```

| File | Put here |
|---|---|
| **`.env`** (from `.env.example`) | Secrets and connection strings: database, Redis, Qdrant, model and data keys, the four production secrets. |
| **`config.yaml`** (from `config.example.yaml`, optional) | Everything else you want to change: pools, worker limits, document reading, MCP server locations, and the **defaults users start from** in the Settings screen (`settings_defaults:`). |
| **Settings screen** (in the app) | What each admin, user and portfolio chooses: models per job, retrieval, answers, modules, prompts, documents, quant, appearance. |

Every setting has one name that works as an environment variable and as a `config.yaml` key; `config.example.yaml` lists them all with their defaults. Product settings resolve as *code defaults → deployment defaults (config.yaml / `SETTINGS__<SECTION>__<KEY>` variables) → admin → user → portfolio → per request*.

```bash
cd backend
python -m app.core.config        # every setting, its value (secrets masked), where it came from, and any problems
```

**The essentials**

| Variable | Purpose |
|---|---|
| `OPENAI_API_KEY` | Embeddings for all search, filing captions, and the default models. Users can bring other providers for chat, but search needs this key. |
| `DATABASE_URL`, `REDIS_URL`, `QDRANT_URL` (+ `QDRANT_API_KEY`) | The three services. |
| `FRED_API_KEY`, `GOOGLE_API_KEY` | Macro data; quant chart summaries. |
| `SEC_USER_AGENT` | Your company name and contact email, sent to SEC EDGAR as SEC requires. |
| `JWT_SECRET_KEY`, `APP_SECRET_KEY`, `INTEGRATION_SECRET_KEY`, `MCP_SHARED_SECRET` | Login tokens, saved provider keys, connector credentials, the Postgres tool's per-user token. Required in production; generate with `python -c "import secrets; print(secrets.token_hex(32))"`. |
| `CORS_ALLOWED_ORIGINS` | The web UI's address(es). |
| `APP_ENV` | `production` turns on the startup checks below. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` (+ `SMTP_SECURITY`, `REPORT_EMAIL_ALLOWED_DOMAINS`) | Optional. Turns on emailing reports; without `SMTP_HOST` the Email button explains it is off. `REPORT_EMAIL_ALLOWED_DOMAINS` limits recipients to your firm's domains. |
| `PUBLIC_API_URL` | This API's address as browsers and email readers reach it. Images pasted into reports are served from it when Cloudinary is not set. |

---

## Running in production

**On a fresh Linux VM (Docker and the compose plugin installed), this is the whole procedure:**

```bash
git clone https://github.com/Ganesh-K-Indium/Investment_Analyst.git && cd Investment_Analyst
./scripts/vm_setup.sh http://VM_ADDRESS        # writes .env (production, new secrets, CORS, UI address); the address browsers use
nano .env                                       # add OPENAI_API_KEY (required), FRED_API_KEY, SEC_USER_AGENT, GOOGLE_API_KEY, TAVILY_API_KEY...
./scripts/vm_setup.sh http://VM_ADDRESS        # builds and starts everything (UI :3000, API :8000)
docker compose exec api python -m app.make_admin you@firm.com    # after creating your account in the UI
```

Back up `.env` (losing `APP_SECRET_KEY` or `INTEGRATION_SECRET_KEY` makes saved keys unreadable). Postgres, Redis and Qdrant listen on the VM's loopback only; open just ports 3000 and 8000 (or put a TLS reverse proxy in front). Update with `git pull && docker compose --profile ui up -d --build`: always the whole stack, because the workers share the API container's network.

The details behind each step:

1. **Secrets and safety.** Set `APP_ENV=production`, the four secrets above, `CORS_ALLOWED_ORIGINS` to the UI's address (production ignores the localhost-only development regex). The API and workers refuse to start until these are in place. On a shared server also set `LLM_ALLOW_PRIVATE_URLS=0` and keep `MCP_ALLOW_PRIVATE_URLS=0`.
2. **Start.** `docker compose --profile ui up -d --build`. Build the UI with `VITE_API_BASE_URL` set to the address browsers use for the API. Every service restarts automatically after a reboot.
3. **Scale.** One API process and more interactive workers: `docker compose up -d --scale worker-interactive=2`. Defaults suit about 50 active users on **8 vCPU / 32 GB**; 4 vCPU / 16 GB is enough for around 10. Above that, your model provider's rate limits are usually the ceiling.
4. **Data.** Back up Postgres (`pg_dump`) and the `data/` folder (filings, uploads, keys). Qdrant can be rebuilt by re-ingesting, or snapshotted.
5. **Health.** `GET /health` reports the database and Redis; `GET /quant/health` reports the MCP servers.

Hosting on an internal virtual machine is covered in [docs/VM_Hosting_Proposal.pdf](docs/VM_Hosting_Proposal.pdf).

---

## Testing

```bash
python3 scripts/dev.py check             # everything a change must pass: backend tests, then the web UI's lint, type check and build
python3 scripts/dev.py test              # backend tests only (or, from backend/: pytest). About 2 minutes; no running services needed
cd frontend && npm run lint && npm run build     # web UI only
cd backend
python scripts/extraction_eval.py        # finance extraction accuracy on sample statements (local OCR, no model calls)
EVAL_TOKEN=… EVAL_THREAD_ID=… python scripts/rag_eval.py    # question set against a running API (uses models)
python ../scripts/dev.py alpha-eval      # ALPHA on real tickers: completeness, fact checks, revenue vs filings, stance stability (uses models)
```

How the backend suite is organised and how to add a test: [backend/tests/README.md](backend/tests/README.md). Every push and pull request runs the same checks in GitHub Actions (`.github/workflows/ci.yml`): backend tests on Python 3.11 and 3.13, and the web UI's lint, type check and build.

---

## Project structure

```
Investment_Analyst/
├── backend/                 All Python code. Run backend commands from here.
│   ├── app/                 FastAPI app
│   │   ├── main.py          App factory, startup and shutdown, /health
│   │   ├── worker.py        Background worker settings
│   │   ├── core/            config.py (all deployment settings), paths, logging, middleware, concurrency
│   │   ├── api/             One router per resource
│   │   ├── services/        Business logic (settings, providers, documents, chat, connectors, MCP)
│   │   ├── jobs/            Job queue, background jobs, chat streaming through the workers
│   │   ├── docproc/         Document-reading engine: OCR, layout, tables, figures, finance checks
│   │   └── auth/  database/  utils/
│   ├── rag/                 LangGraph RAG pipeline, vector store client, re-ranking, prompts
│   ├── quant/               Quant supervisor and agents, five MCP servers
│   ├── ingestion/           SEC filings, images, EDGAR, Form 4, macro data
│   ├── alembic/             Database migrations
│   ├── scripts/             Ingestion CLI, evaluations, developer tools
│   ├── tests/               pytest suite
│   ├── docker/              Container entrypoints
│   ├── pyproject.toml       Direct dependencies (edit this) and supported Python versions
│   ├── uv.lock              Resolved dependency graph (generated)
│   └── requirements.txt     Exact versions for every OS (generated; what pip and Docker install)
├── frontend/                Web UI: React 19 + TypeScript + Vite (see frontend/README.md)
│   ├── src/                 pages/, features/, components/, services/ (one module per API resource), store/, context/
│   ├── package.json         Dependencies (npm) and scripts: dev, build, lint
│   └── Dockerfile           Production build served on port 80
├── docs/                    Architecture guide and reference documents
├── scripts/                 dev.py: setup, start, check, test, lock on any OS (start_api / start_mcp_servers wrap it)
├── .github/workflows/       CI: backend tests and web UI checks on every push
├── data/                    Runtime files (git-ignored)
├── docker-compose.yml
├── .env.example             Secrets and connection strings
└── config.example.yaml      Every other setting, with defaults (generated from backend/app/core/config.py)
```

---

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| The API refuses to start with a configuration error | Read the message: a production secret is missing, or a value in `config.yaml` / a `SETTINGS__` variable is misspelled or invalid. `python -m app.core.config` shows what is in force. |
| Background runs stay queued | The workers are not running. `dev.py start` runs them; check `dev.py status` and `data/logs/dev/worker-*.log`. |
| `dev.py setup` says the Python version is wrong | Run it with Python 3.11–3.13: `py -3.12 scripts\dev.py setup` (Windows), `python3.12 scripts/dev.py setup` (macOS/Linux). |
| Ctrl+C seemed not to stop, or `start` says port 8000 is in use | Run `python scripts/dev.py stop`: it stops whatever an earlier run left behind. |
| A process stops right after `dev.py start` | Its log in `data/logs/dev/` says why; usually a missing key in `.env` or a service that is not running. |
| Installing dependencies tries to compile something | You are on an Intel Mac (PyMuPDF has no wheel there) or an unsupported Python. Use Python 3.11–3.13, install Xcode's command-line tools, or use Docker. |
| Everyone is signed out on each restart | `JWT_SECRET_KEY` is unset, so a new key is generated per start. Set it in `.env`. |
| Saved provider keys stop working | `APP_SECRET_KEY` changed. Users re-enter their keys. |
| A quant answer says an agent is unavailable | Its MCP server is not running. `dev.py status`, the `mcp-*.log` files in `data/logs/dev/`, and `/quant/health`. |
| The API in Docker cannot reach the database | `COMPOSE_DATABASE_URL` points somewhere unreachable; leave it unset to use the compose Postgres. |
| Scans are not read | Tesseract is missing: `python scripts/dev.py ocr` says so, and `dev.py ocr add tesseract` installs it. If it is installed somewhere unusual, set `TESSERACT_CMD`. |
| `Failed loading language` from Tesseract | `TESSERACT_LANG` names a language whose data is not installed. See [OCR engines](#ocr-engines) → Languages. |
| `ocr add paddleocr` or `doctr` says it cannot be installed | No pre-built package exists for this machine (e.g. an Intel Mac). Use RapidOCR, or Docker on Linux x86-64. |
| Table extraction tests fail | PyMuPDF 1.x is installed. `pip install "pymupdf>=2.1"`. |
| The UI build fails in Docker or locally | Node is older than 20.19. Use Node 22. |
| Database errors after switching branches | The database is migrated past this branch's revision. Use a separate database (`COMPOSE_PROJECT_NAME`) or `alembic downgrade`. |
| Charts have no hosted image | Cloudinary is not configured; charts are still generated. |
| Email says it isn't set up on this server | `SMTP_HOST` is empty. Set the `SMTP_*` variables; `python -m app.core.config` shows what is in force. |
| An image in an emailed report doesn't show for the reader | It was uploaded while Cloudinary was off and `PUBLIC_API_URL` is `localhost`. The attached PDF always has it; set `PUBLIC_API_URL` to the public address or configure Cloudinary. |
| Older runs show no title, stance or cost on the dashboards | They were made before those fields existed: run `python scripts/dev.py backfill-insights` once. |
| A model's cost shows "—" | Its price is unknown (a new or self-hosted model). Tokens are still counted; set a price with `model_prices` in `config.yaml`. |

---

## Documentation

| Document | Covers |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Code layout and rules, configuration, request and chat flows, RAG, ingestion, documents, quant, concurrency, data model, API reference, how to extend, known limitations |
| [config.example.yaml](config.example.yaml) | Every deployment setting with its default and meaning |
| [frontend/README.md](frontend/README.md) | The web UI: structure, conventions, how it talks to the API |
| [backend/tests/README.md](backend/tests/README.md) | The backend test suite and how to add tests |
| [scripts/README.md](scripts/README.md) | The developer tool (`dev.py`) and launch scripts |
| [docs/options_mcp/](docs/options_mcp/) | The options intelligence agent and the raw data it works from |
| [docs/RAG_TEST_QUESTIONS.md](docs/RAG_TEST_QUESTIONS.md) | Manual question checklist for the research agent |
| [docs/VM_Hosting_Proposal.pdf](docs/VM_Hosting_Proposal.pdf) | Hosting on an internal virtual machine |

---

<div align="center">

**Built with** FastAPI · LangGraph · LangChain · Qdrant · PostgreSQL · Redis and Arq · FastMCP · Playwright · Tesseract · OpenAI · Google Gemini

</div>
