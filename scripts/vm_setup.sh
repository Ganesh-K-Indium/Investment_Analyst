#!/usr/bin/env bash
# One-time setup of a Linux VM: writes a production .env (fresh secrets, safe CORS) and starts the whole stack.
#   ./scripts/vm_setup.sh http://HOST_OR_DOMAIN            # e.g. http://10.0.0.25  or  https://analyst.firm.com
# Needs Docker with the compose plugin. Afterwards edit .env to add OPENAI_API_KEY (required), FRED_API_KEY, GOOGLE_API_KEY,
# TAVILY_API_KEY..., then run `docker compose --profile ui up -d`. Safe to re-run: an existing .env is never overwritten.
set -euo pipefail
cd "$(dirname "$0")/.."

BASE="${1:?Usage: $0 http://HOST_OR_DOMAIN   (the address browsers use; the UI is on :3000 and the API on :8000 of it)}"
BASE="${BASE%/}"
HOST="${BASE%%:[0-9]*}"; HOST="${HOST%/}"          # scheme://host without a port
command -v docker >/dev/null || { echo "Docker is not installed (https://docs.docker.com/engine/install/ubuntu/)"; exit 1; }
docker compose version >/dev/null || { echo "The Docker compose plugin is missing (apt install docker-compose-plugin)"; exit 1; }

if [ -f .env ]; then
    echo ".env already exists; leaving it alone."
else
    hex()    { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
    fernet() { head -c 32 /dev/urandom | base64 | tr '+/' '-_'; }
    NEW=.env.new; cp .env.example "$NEW"            # written to .env only when complete, so a failure never leaves a half-made file
    set_kv() { sed -i.bak "s|^$1=.*|$1=$2|" "$NEW" && rm -f "$NEW.bak"; }
    set_kv APP_ENV production
    set_kv POSTGRES_PASSWORD "$(hex)"
    set_kv JWT_SECRET_KEY "$(hex)"
    set_kv APP_SECRET_KEY "$(hex)"
    set_kv INTEGRATION_SECRET_KEY "$(fernet)"
    set_kv MCP_SHARED_SECRET "$(hex)"
    set_kv CORS_ALLOWED_ORIGINS "${HOST}:3000"
    set_kv PUBLIC_API_URL "${HOST}:8000"
    echo "VITE_API_BASE_URL=${HOST}:8000" >> "$NEW"     # baked into the UI at build time
    chmod 600 "$NEW"; mv "$NEW" .env
    echo "Wrote .env with new secrets. BACK IT UP: losing APP_SECRET_KEY / INTEGRATION_SECRET_KEY makes saved keys unreadable."
fi

if ! grep -q '^OPENAI_API_KEY=.\+' .env; then
    echo "OPENAI_API_KEY is empty in .env. Add it (and the other keys), then run:  docker compose --profile ui up -d --build"
    exit 0
fi
docker compose --profile ui up -d --build
echo "Started. UI: ${HOST}:3000   API health: ${HOST}:8000/health"
echo "Create your account in the UI, then make it admin:  docker compose exec api python -m app.make_admin you@firm.com"
