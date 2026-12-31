#!/bin/sh
# Makes the hero's voice (spec §5.3): the headline and the line under it, read by Voisynk's own
# engine (Kokoro, the Heart voice, 1×), plus each word's timing. Run it again whenever src/data/hero.ts changes.
# Needs uv (the speech experiment's Python) and macOS's afconvert. The first run downloads the voice (~330 MB).
set -eu
web="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$web/../.." && pwd)"
speech="$repo/experiments/day3-timing/speech"
out="$repo/experiments/day3-timing/out"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

node "$web/scripts/hero-text.ts" > "$work/hero.txt"
(cd "$speech" && uv run generate.py --voice af_heart "$work/hero.txt")

mkdir -p "$web/public/hero"
afconvert -f m4af -d aac -b 48000 "$out/hero.af_heart.wav" "$web/public/hero/hero.m4a"
node -e '
  const fs = require("node:fs");
  const r = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const words = r.words.map(({ text, start, end }) => ({ text, start, end }));
  fs.writeFileSync(process.argv[2], JSON.stringify({ text: r.text, voice: r.voice, words }, null, 2) + "\n");
' "$out/hero.af_heart.json" "$web/src/data/hero-words.json"
echo "Made public/hero/hero.m4a and src/data/hero-words.json"
