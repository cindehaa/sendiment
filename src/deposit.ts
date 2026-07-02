import type { FontPresetId } from "./constants";
import {
  DEPOSIT_SETTLE_TAIL_MS,
  DEPOSIT_TIME_BUDGET_MS,
  MIN_SPAWN_GAP_MS,
} from "./constants";
import { isDepositableChar } from "./utils";

export function depositSpawnGapMs(charCount: number): number {
  if (charCount <= 1) return MIN_SPAWN_GAP_MS;
  const spawnWindowMs = DEPOSIT_TIME_BUDGET_MS - DEPOSIT_SETTLE_TAIL_MS;
  const budgetGap = Math.floor(spawnWindowMs / (charCount - 1));
  return Math.min(MIN_SPAWN_GAP_MS, Math.max(1, budgetGap));
}

export interface DepositChar {
  char: string;
  fontId: FontPresetId;
}

export function syncCharFonts(
  prevText: string,
  nextText: string,
  prevFonts: FontPresetId[],
  activeFont: FontPresetId,
): FontPresetId[] {
  if (nextText.length === 0) return [];

  if (nextText.length > prevText.length && nextText.startsWith(prevText)) {
    const added = nextText.length - prevText.length;
    return [...prevFonts, ...Array<FontPresetId>(added).fill(activeFont)];
  }

  if (nextText.length < prevText.length && prevText.startsWith(nextText)) {
    return prevFonts.slice(0, nextText.length);
  }

  let prefixLength = 0;
  while (
    prefixLength < prevText.length &&
    prefixLength < nextText.length &&
    prevText[prefixLength] === nextText[prefixLength]
  ) {
    prefixLength += 1;
  }

  const kept = prevFonts.slice(0, prefixLength);
  const newCount = nextText.length - prefixLength;
  return [...kept, ...Array<FontPresetId>(newCount).fill(activeFont)];
}

export function toDepositChars(
  text: string,
  charFonts: FontPresetId[],
  fallbackFont: FontPresetId,
): DepositChar[] {
  const chars: DepositChar[] = [];

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (!isDepositableChar(char)) continue;
    chars.push({
      char: char === "\n" ? " " : char,
      fontId: charFonts[index] ?? fallbackFont,
    });
  }

  return chars;
}
