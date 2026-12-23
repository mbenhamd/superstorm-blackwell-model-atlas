#!/usr/bin/env bash
# Preuve AMD-01 : deux instantanés Git identiques autour du build web.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"

if ! command -v bun >/dev/null 2>&1; then
  echo "bun est requis pour la preuve de build" >&2
  exit 2
fi

if [[ -n "$(git status --porcelain --untracked-files=no -- .)" ]]; then
  echo "l'arbre suivi doit être propre avant la preuve" >&2
  exit 1
fi

uv run --locked python -m scripts.quality.verify_edition --root "$root" verify

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
before="$tmp/before.json"
after="$tmp/after.json"

uv run --locked python -m scripts.quality.verify_edition --root "$root" snapshot >"$before"
bun --cwd=apps/web run build
uv run --locked python -m scripts.quality.verify_edition --root "$root" snapshot >"$after"

if ! cmp -s "$before" "$after"; then
  echo "l'inventaire Git a changé pendant le build web" >&2
  diff -u "$before" "$after" >&2 || true
  exit 1
fi

if [[ -n "$(git status --porcelain --untracked-files=no -- .)" ]]; then
  echo "le build web a modifié un fichier suivi" >&2
  git status --short --untracked-files=no -- . >&2
  exit 1
fi

uv run --locked python -m scripts.quality.verify_edition --root "$root" verify
echo "edition build: OK"
