#!/usr/bin/env bash
# Re-télécharge @mozilla/readability et fige Readability.js dans src/reader/.
# Usage : tools/vendor-readability.sh [version]   (défaut : la version ci-dessous)
set -euo pipefail

VERSION="${1:-0.6.0}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "→ @mozilla/readability@${VERSION}"
curl -fsSL "https://registry.npmjs.org/@mozilla/readability/-/readability-${VERSION}.tgz" \
  | tar -xz -C "$TMP"

cp "$TMP/package/Readability.js" "$ROOT/src/reader/readability.js"
cp "$TMP/package/Readability-readerable.js" "$ROOT/src/reader/readerable.js"
cp "$TMP/package/LICENSE.md" "$ROOT/LICENSE-readability.md" 2>/dev/null \
  || cp "$TMP/package/LICENSE" "$ROOT/LICENSE-readability.md"

echo "✓ src/reader/readability.js ($(wc -l < "$ROOT/src/reader/readability.js") lignes)"
echo "✓ src/reader/readerable.js   ($(wc -l < "$ROOT/src/reader/readerable.js") lignes)"
