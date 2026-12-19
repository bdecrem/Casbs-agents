#!/bin/bash
# Builds the image of Builder's sealed computers, workshop-box:2, on the server, from ops/box/Containerfile. Touches
# nothing of Ola's: its own tag, built under a temporary tag first. Apple's builder is started if needed and stopped
# again afterwards only if this script started it.
set -euo pipefail
export PATH=/usr/local/bin:/usr/bin:/bin
HERE="$(cd "$(dirname "$0")" && pwd)"
TAG=workshop-box:2
TMP="workshop-box:build-$(date +%s)"
had_builder=0
container builder status 2>/dev/null | grep -qE '^buildkit[[:space:]].*running' && had_builder=1
container build --progress plain -t "$TMP" -f "$HERE/Containerfile" "$HERE"
container image tag "$TMP" "$TAG"
container image delete "$TMP" >/dev/null 2>&1 || true
[ "$had_builder" = 1 ] || container builder stop >/dev/null 2>&1 || true
echo "built $TAG"
