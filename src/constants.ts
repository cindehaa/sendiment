export const FADE_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

/** Entire deposit (spawn + last letter settle) should finish within this window. */
export const DEPOSIT_TIME_BUDGET_MS = 7000;
/** Reserve for the final letter to fall and freeze after the last spawn. */
export const DEPOSIT_SETTLE_TAIL_MS = 750;
/** Pacing cap for small deposits — large ones use a shorter budget-derived gap. */
export const MIN_SPAWN_GAP_MS = 55;
export const MAX_DEPOSIT_CHARS = 1000;
/** Steady-state pipeline: ~MAX_DEPOSIT_CHARS / DEPOSIT_TIME_BUDGET_SEC. */
export const MAX_ACTIVE_FALLING = Math.ceil(MAX_DEPOSIT_CHARS / 7);

export const SETTLE_VELOCITY_THRESHOLD = 0.15;

export const SETTLE_COLOR_LERP = 0.004;

export const DARK_TAN = { r: 98, g: 76, b: 54 };
export const FRESH_TAN = { r: 148, g: 118, b: 86 };
/** Dimmer sand once a letter has settled in the pile. */
export const SETTLED_TAN = { r: 86, g: 66, b: 48 };

export const DARK_GRAY = { r: 26, g: 26, b: 26 };
export const FRESH_GRAY = { r: 80, g: 80, b: 80 };
export const SETTLED_GRAY = { r: 184, g: 184, b: 184 };

export const FRESH_MOON = { r: 210, g: 210, b: 216 };
export const SETTLED_MOON = { r: 130, g: 130, b: 138 };
export const DARK_MOON = { r: 170, g: 170, b: 176 };

export const FONT_PRESETS = [
  {
    id: "dm-sans",
    label: "soft",
    family: "'DM Sans', system-ui, sans-serif",
  },
  {
    id: "instrument",
    label: "serif",
    family: "'Instrument Serif', Georgia, serif",
  },
  {
    id: "plex-mono",
    label: "mono",
    family: "'IBM Plex Mono', ui-monospace, monospace",
  },
  {
    id: "caveat",
    label: "scribble",
    family: "'Caveat', cursive",
  },
] as const;

export type FontPresetId = (typeof FONT_PRESETS)[number]["id"];

export const DEFAULT_FONT_ID: FontPresetId = "dm-sans";

export function getFontFamily(id: FontPresetId): string {
  const preset = FONT_PRESETS.find((f) => f.id === id);
  return preset?.family ?? FONT_PRESETS[0].family;
}
