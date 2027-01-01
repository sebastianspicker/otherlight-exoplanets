#!/usr/bin/env bash
# Runs the static checks of the science service in its locked environment; CI runs the same file.

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

in_service() {
  uv run --project services/science --locked --extra dev "$@"
}

in_service ruff format --check services/science
in_service ruff check services/science
in_service ruff format --check --config services/science/pyproject.toml scripts
in_service ruff check --config services/science/pyproject.toml scripts
bash scripts/check-complexity.sh
in_service python scripts/export-research-contracts.py --check
in_service pyright services/science
in_service pyright scripts/*.py
