import type { FontPresetId } from "./constants";
import { getViewportMetrics } from "./viewport";
import { letterOpacity } from "./utils";

export interface StoredLetter {
  id: string;
  char: string;
  angle: number;
  fontId: FontPresetId;
  createdAt: number;
  depositDarkness: number;
  settledAmount: number;
  /** Horizontal position as a fraction of viewport width (0–1). */
  nx: number;
  /**
   * Distance above the floor in viewport-width units (not height).
   * Keeps pile spacing consistent when viewport height changes.
   */
  yAboveFloorNorm: number;
}

export interface LetterSnapshot {
  version: 3;
  /** Viewport width when this snapshot was saved — used to scale legacy piles. */
  referenceWidth: number;
  referenceHeight: number;
  letters: StoredLetter[];
}

const STORAGE_KEY = "sendiment-letters-v2";
const LEGACY_STORAGE_KEY = "sendiment-letters-v1";

export const LINE_HEIGHT = 22;
export const FLOOR_BOTTOM_PADDING = 8;
export const FLOOR_BODY_HEIGHT = 40;

/** Letter body center when resting flush on the floor. */
export function getFloorY(
  viewportHeight = getViewportMetrics().height,
): number {
  return viewportHeight - LINE_HEIGHT / 2 - FLOOR_BOTTOM_PADDING;
}

/** Matter.js floor rectangle center (top edge at letter bottom). */
export function getFloorBodyCenterY(
  viewportHeight = getViewportMetrics().height,
): number {
  const floorTopY = viewportHeight - FLOOR_BOTTOM_PADDING;
  return floorTopY + FLOOR_BODY_HEIGHT / 2;
}

export function normalizePosition(
  x: number,
  y: number,
  viewportWidth = getViewportMetrics().width,
  viewportHeight = getViewportMetrics().height,
): Pick<StoredLetter, "nx" | "yAboveFloorNorm"> {
  const safeWidth = Math.max(1, viewportWidth);
  const floorY = getFloorY(viewportHeight);
  return {
    nx: x / safeWidth,
    yAboveFloorNorm: (floorY - y) / safeWidth,
  };
}

export function denormalizePosition(
  nx: number,
  yAboveFloorNorm: number,
  viewportWidth = getViewportMetrics().width,
  viewportHeight = getViewportMetrics().height,
): { x: number; y: number } {
  const floorY = getFloorY(viewportHeight);
  const x = nx * viewportWidth;
  const y = floorY - yAboveFloorNorm * viewportWidth;
  const minY = LINE_HEIGHT / 2 + FLOOR_BOTTOM_PADDING;

  return {
    x: Math.min(viewportWidth - 8, Math.max(8, x)),
    y: Math.min(floorY, Math.max(minY, y)),
  };
}

/** True when a letter is close to the floor plane (not piled). */
export function isLetterNearFloor(
  yAboveFloorNorm: number,
  viewportWidth = getViewportMetrics().width,
  viewportHeight = getViewportMetrics().height,
): boolean {
  const floorY = getFloorY(viewportHeight);
  const letterY = floorY - yAboveFloorNorm * viewportWidth;
  return floorY - letterY <= LINE_HEIGHT * 1.5;
}

/** Whether a saved letter should load frozen in the pile vs fall on load. */
export function shouldLoadAsStatic(letter: StoredLetter): boolean {
  if (letter.settledAmount >= 0.95) return true;
  if (letter.settledAmount < 1 && isLetterNearFloor(letter.yAboveFloorNorm)) {
    return true;
  }
  return false;
}

/** @deprecated Use isLetterNearFloor — pile letters are not near the floor. */
export function isLetterAtRest(
  yAboveFloorNorm: number,
  viewportWidth?: number,
  viewportHeight?: number,
): boolean {
  return isLetterNearFloor(yAboveFloorNorm, viewportWidth, viewportHeight);
}

/** v2 stored vertical distance normalized by viewport height — convert to width units. */
function migrateV2YNorm(
  yAboveFloorNorm: number,
  referenceHeight: number,
  referenceWidth: number,
): number {
  const pixelOffset = yAboveFloorNorm * referenceHeight;
  return pixelOffset / referenceWidth;
}

function parseSnapshot(raw: string): LetterSnapshot | null {
  const parsed = JSON.parse(raw) as {
    version?: number;
    referenceWidth?: number;
    referenceHeight?: number;
    letters?: StoredLetter[];
  };

  if (!Array.isArray(parsed.letters)) return null;

  const metrics = getViewportMetrics();
  const now = Date.now();
  const letters = parsed.letters.filter(
    (letter) => letterOpacity(letter.createdAt, now) > 0.01,
  );

  if (parsed.version === 3) {
    return {
      version: 3,
      referenceWidth: parsed.referenceWidth ?? metrics.width,
      referenceHeight: parsed.referenceHeight ?? metrics.height,
      letters,
    };
  }

  if (parsed.version === 2) {
    const refW = metrics.width;
    const refH = metrics.height;
    return {
      version: 3,
      referenceWidth: refW,
      referenceHeight: refH,
      letters: letters.map((letter) => ({
        ...letter,
        yAboveFloorNorm: migrateV2YNorm(
          letter.yAboveFloorNorm,
          refH,
          refW,
        ),
      })),
    };
  }

  return null;
}

export function clearLetterStorage(): void {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(LEGACY_STORAGE_KEY);
}

export function loadLetterSnapshot(): LetterSnapshot | null {
  localStorage.removeItem(LEGACY_STORAGE_KEY);

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const snapshot = parseSnapshot(raw);
    if (!snapshot) {
      clearLetterStorage();
      return null;
    }

    return snapshot;
  } catch {
    clearLetterStorage();
    return null;
  }
}

export function saveLetterSnapshot(letters: StoredLetter[]): void {
  const metrics = getViewportMetrics();
  const payload: LetterSnapshot = {
    version: 3,
    referenceWidth: metrics.width,
    referenceHeight: metrics.height,
    letters,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}
