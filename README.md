# sendiment

let your sentiments settle.

## run locally

```bash
npm install
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`).

## what it does

- Type in the glass text box at the bottom
- Press **Enter** or click **deposit** to release your words
- Each character falls with slow, water-like physics and piles at the bottom
- Recently typed letters start darker and fade to gray as they settle
- Letters persist in localStorage and fade out over 30 days
- Soft rain ambient (looped mp3), typewriter clicks, and random chimes on collision
- Pen icon to switch fonts; volume toggle beside the box

## ambient audio

The background rain track is bundled at `public/audio/ambient-rain.mp3` (13:22 loop).

To re-download from YouTube:

```bash
npm run download:audio
```

Requires `yt-dlp` (`pip install yt-dlp`) and `ffmpeg` (`brew install ffmpeg`).
