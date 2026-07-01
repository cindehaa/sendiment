#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT/public/audio"
URL="https://www.youtube.com/watch?v=DonD50HCtt0"
OUT_FILE="$OUT_DIR/ambient-rain.mp3"
LOOP_SECONDS="${LOOP_SECONDS:-802}"

mkdir -p "$OUT_DIR"

if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "yt-dlp is required. Install with: pip install yt-dlp" >&2
  exit 1
fi

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg is required. Install with: brew install ffmpeg" >&2
  exit 1
fi

echo "Downloading ambient audio from YouTube..."
yt-dlp \
  -f bestaudio \
  --no-playlist \
  --output "$OUT_DIR/ambient-rain.%(ext)s" \
  "$URL"

DOWNLOADED="$(find "$OUT_DIR" -maxdepth 1 -name 'ambient-rain.*' ! -name '*.mp3' | head -1)"
if [[ -z "$DOWNLOADED" || ! -f "$DOWNLOADED" ]]; then
  echo "Download failed — no source audio file found in $OUT_DIR" >&2
  ls -la "$OUT_DIR" >&2
  exit 1
fi

echo "Trimming to ${LOOP_SECONDS}s (13:22) and converting to mp3..."
ffmpeg \
  -i "$DOWNLOADED" \
  -t "$LOOP_SECONDS" \
  -codec:a libmp3lame \
  -b:a 96k \
  -ar 44100 \
  -ac 2 \
  "$OUT_FILE" \
  -y

rm -f "$DOWNLOADED"

echo "Saved to $OUT_FILE"
ls -lh "$OUT_FILE"
