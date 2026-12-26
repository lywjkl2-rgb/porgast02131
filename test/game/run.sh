#!/usr/bin/env bash
# 사용법: test/game/run.sh <pokerogue 체크아웃 경로>  (의존성 설치와 locales 서브모듈 필요)
set -euo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"
dest="$1/test/tests/pokerogue-assistant"
trap 'rm -rf "$dest"' EXIT
mkdir -p "$dest"
cp -r "$here/src" "$here/test/game/assistant.test.ts" "$dest/"
cd "$1"
npx vitest run --silent=passed-only test/tests/pokerogue-assistant
