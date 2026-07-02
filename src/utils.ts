import { MAX_DEPOSIT_CHARS } from "./constants";
import type { ThemeId } from "./theme";
import {
  DARK_GRAY,
  DARK_MOON,
  DARK_TAN,
  FADE_DURATION_MS,
  FRESH_GRAY,
  FRESH_MOON,
  FRESH_TAN,
  SETTLED_GRAY,
  SETTLED_MOON,
  SETTLED_TAN,
} from "./constants";

const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

export function isDepositableChar(char: string): boolean {
  if (char.length !== 1) return false;
  if (EMOJI_PATTERN.test(char)) return false;
  const code = char.codePointAt(0)!;
  if (code < 32 && char !== "\n" && char !== "\t") return false;
  return true;
}

export function filterDepositableText(text: string): string {
  return [...text]
    .filter(isDepositableChar)
    .slice(0, MAX_DEPOSIT_CHARS)
    .join("");
}

export function lerpColor(from: number, to: number, t: number): number {
  return Math.round(from + (to - from) * Math.min(1, Math.max(0, t)));
}

export function letterOpacity(createdAt: number, now: number): number {
  const age = now - createdAt;
  if (age >= FADE_DURATION_MS) return 0;
  const remaining = 1 - age / FADE_DURATION_MS;
  return remaining * remaining;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

function lerpRgb(from: Rgb, to: Rgb, t: number): Rgb {
  return {
    r: lerpColor(from.r, to.r, t),
    g: lerpColor(from.g, to.g, t),
    b: lerpColor(from.b, to.b, t),
  };
}

interface LetterPalette {
  dark: Rgb;
  fresh: Rgb;
  settled: Rgb;
  glowStrength: number;
}

const LETTER_PALETTES: Record<ThemeId, LetterPalette> = {
  ocean: {
    dark: DARK_TAN,
    fresh: FRESH_TAN,
    settled: SETTLED_TAN,
    glowStrength: 0.22,
  },
  sun: {
    dark: DARK_GRAY,
    fresh: FRESH_GRAY,
    settled: SETTLED_GRAY,
    glowStrength: 0.08,
  },
  moon: {
    dark: DARK_MOON,
    fresh: FRESH_MOON,
    settled: SETTLED_MOON,
    glowStrength: 0.16,
  },
};

export function letterColor(
  theme: ThemeId,
  depositDarkness: number,
  settledAmount: number,
): Rgb {
  const palette = LETTER_PALETTES[theme];
  const fresh = lerpRgb(palette.dark, palette.fresh, 1 - depositDarkness);
  return lerpRgb(fresh, palette.settled, settledAmount);
}

export function letterGlowStrength(
  theme: ThemeId,
  settledAmount: number,
): number {
  const palette = LETTER_PALETTES[theme];
  return palette.glowStrength * (1 - settledAmount * 0.65);
}

export function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
