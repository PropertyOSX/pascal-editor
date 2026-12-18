#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(git branch --show-current)" == propertyos/customer-mode ]] || { echo "Expected propertyos/customer-mode"; exit 1; }
: "${CODESPACE_NAME:?Run in the existing private Codespace}"
: "${STUDIO_OWNER_EMAIL:?Set the verified owner email}"
: "${AMPLIFY_BACKEND_PUBLISHABLE_KEY:?Set the Studio publishable key in Codespaces secrets}"
for package in core geometry-script viewer nodes ifc-converter mcp; do
  [[ -d packages/$package/dist ]] || { echo "Missing $package outputs. No build started."; exit 1; }
done
url=$(gh codespace ports -c "$CODESPACE_NAME" --json sourcePort,visibility,browseUrl --jq '.[] | select(.sourcePort==3003 and (.visibility|ascii_downcase)=="private") | .browseUrl')
url=${url%/}
[[ "$url" == "https://$CODESPACE_NAME-3003.app.github.dev" ]] || { echo "Forward 3003 as Private in the Codespace Ports tab first."; exit 1; }
export PASCAL_PUBLIC_URL="$url" PASCAL_AUTH=decoratus
export PASCAL_DATA_DIR="$PWD/.studio-staging-data"
unset PASCAL_SCENE_API_TOKEN
PASCAL_ADMIN_PASSWORD=$(node -p "require('node:crypto').randomBytes(48).toString('hex')")
export PASCAL_ADMIN_PASSWORD
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=3072}" RAYON_NUM_THREADS=2
echo "Private staging: $url/customer"
cd apps/editor
exec ../../node_modules/.bin/next dev -H 127.0.0.1 --port 3003
