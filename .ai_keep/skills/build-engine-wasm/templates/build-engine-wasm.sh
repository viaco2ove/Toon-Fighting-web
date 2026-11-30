#!/usr/bin/env bash
# Build the Ikemen GO web wasm engine (build-engine-wasm skill template).
#
# {{ENGINE_REPO}} = engine source repo   (default ../Toon-WebMUGEN-2.0/ikemen-go-web)
# {{GO_DIR}}     = Go install root with bin/go.exe (default D:/Go)
# {{GOPATH}}    = Go module cache root  (default D:/go-workspace)
# {{GOPROXY}}   = module proxy          (default https://goproxy.cn,direct)
#
# Usage:
#   bash build-engine-wasm.sh            # compile into <ENGINE_REPO>/bin/
#   bash build-engine-wasm.sh --deploy   # also overwrite <project>/ikemen.wasm (backs up first)
#
# Products:
#   <ENGINE_REPO>/bin/ikemen-v2.wasm            (~24.6MB)
#   <ENGINE_REPO>/bin/ikemen-v2.wasm.build.txt  (stamp: engine sha256 + per-file source sha256
#                                               + build command + go version + git commit/dirty)
#
# The stamp exists so you can always answer "is the shipped engine really built
# from this tree?" - that question became unanswerable once (2026-08-28) and the
# stamp prevents a repeat.
set -euo pipefail

ENGINE_REPO="${ENGINE_REPO:-../Toon-WebMUGEN-2.0/ikemen-go-web}"
GO_DIR="${GO_DIR:-D:/Go}"
DEPLOY=0
[[ "${1:-}" == "--deploy" ]] && DEPLOY=1

export PATH="$(cygpath -u "${GO_DIR}" 2>/dev/null || echo "${GO_DIR}")/bin:$PATH"
export GOPATH="${GOPATH_OVERRIDE:-D:/go-workspace}"
export GOPROXY="${GOPROXY_OVERRIDE:-https://goproxy.cn,direct}"
export GOFLAGS="-mod=mod"

GO_BIN="$(cygpath -u "${GO_DIR}" 2>/dev/null || echo "${GO_DIR}")/bin/go.exe"
if [[ ! -f "$GO_BIN" ]]; then
  echo "ERROR: go.exe not found at ${GO_DIR}/bin/go.exe" >&2
  echo "       Install Go 1.23.x (windows-amd64 zip) and extract it to ${GO_DIR}" >&2
  exit 1
fi

cd "$ENGINE_REPO"

echo "== Go version =="
go version
echo "== GOPATH: $GOPATH =="
echo "== engine repo: $(pwd) =="

# Use the engine's own script: it builds AND writes the build stamp.
bash tools/build-engine.sh

OUT="bin/ikemen-v2.wasm"
if [[ ! -f "$OUT" ]]; then
  echo "ERROR: build product missing: $OUT" >&2
  exit 1
fi

echo
echo "built: $(pwd)/$OUT ($(du -h "$OUT" | cut -f1))"

if [[ $DEPLOY == 1 ]]; then
  ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
  TARGET="${ROOT}/ikemen.wasm"
  if [[ -f "$TARGET" ]]; then
    cp -f "$TARGET" "$TARGET.bak-$(date +%Y%m%d-%H%M%S)"
    echo "backed up old wasm"
  fi
  cp -f "$OUT" "$TARGET"
  echo "deployed: $TARGET"
  echo "REMINDER: ikemen.wasm ships inside the APK (android_h5/sync.mjs rootFiles)."
  echo "          Re-run: node .zcode/skills/h5-app-install/deploy.mjs"
  echo "          otherwise the phone still runs the old engine."
fi