#!/usr/bin/env bash
# Starts the local science service with its locked environment, on loopback only.

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

exec uv run --project services/science --locked --extra dev \
  uvicorn --app-dir services/science science_backend.api:create_app \
  --factory --host 127.0.0.1 --port 8765
