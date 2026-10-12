#!/usr/bin/env bash
# Build speakable text for every input, then synthesize every default voice for every sample.
set -euo pipefail
cd "$(dirname "$0")/web"
for f in ../inputs/*.txt ../inputs/*.md; do npm run --silent speakable -- "$f"; done
cd ../speech
uv run generate.py --voices-file voices.txt ../out/speakable/*.txt
