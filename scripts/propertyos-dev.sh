#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Emit the dependency graph once. Keep type-checking separate from the dev server.
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=3072}"
export RAYON_NUM_THREADS=${RAYON_NUM_THREADS:-2}
for package in core geometry-script viewer nodes ifc-converter mcp; do
  echo "Preparing $package"
  node_modules/.bin/tsc --build "packages/$package" --noCheck
  case "$package" in
    viewer) cp packages/viewer/src/ui/theme.css packages/viewer/dist/ui/theme.css ;;
    *) bun scripts/fix-node-esm-imports.ts "packages/$package/dist" ;;
  esac
  if [[ "$package" == geometry-script ]]; then (cd packages/geometry-script && bun scripts/build-sandbox.ts); fi
done
if [[ "${1:-}" == "--prepare-only" ]]; then exit 0; fi
cd apps/editor
exec bun run dev --port "${PORT:-3003}"
