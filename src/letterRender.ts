import type { Body } from "matter-js";
import type { FontPresetId } from "./constants";
import { FONT_PRESETS } from "./constants";
import { denormalizePosition } from "./letterStorage";
import type { ThemeId } from "./theme";
import { letterColor, letterGlowStrength, letterOpacity } from "./utils";

export const LETTER_FONT_SIZE = 18;

const FONT_FAMILY = new Map<FontPresetId, string>(
  FONT_PRESETS.map((preset) => [preset.id, preset.family]),
);

export interface DrawableLetter {
  char: string;
  fontId: FontPresetId;
  createdAt: number;
  depositDarkness: number;
  settledAmount: number;
  nx: number;
  yAboveFloorNorm: number;
}

export function drawLetterToContext(
  ctx: CanvasRenderingContext2D,
  meta: DrawableLetter,
  angle: number,
  theme: ThemeId,
  now: number,
  options?: { glow?: boolean },
): void {
  const fontFamily = FONT_FAMILY.get(meta.fontId) ?? FONT_PRESETS[0].family;
  const color = letterColor(theme, meta.depositDarkness, meta.settledAmount);
  const opacity = letterOpacity(meta.createdAt, now);
  const alpha = opacity * (0.65 + meta.depositDarkness * 0.35);
  if (alpha <= 0.01) return;

  const { x, y } = denormalizePosition(meta.nx, meta.yAboveFloorNorm);
  const withGlow = options?.glow ?? meta.settledAmount < 1;
  const glowStrength = withGlow
    ? letterGlowStrength(theme, meta.settledAmount)
    : 0;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `500 ${LETTER_FONT_SIZE}px ${fontFamily}`;

  if (glowStrength > 0.01) {
    ctx.shadowColor = `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha * glowStrength})`;
    ctx.shadowBlur = 7;
  }

  ctx.fillStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`;
  ctx.fillText(meta.char, 0, 1);
  ctx.restore();
}

export function drawStaticLetter(
  ctx: CanvasRenderingContext2D,
  meta: DrawableLetter,
  angle: number,
  theme: ThemeId,
  now: number,
): void {
  drawLetterToContext(ctx, meta, angle, theme, now, { glow: false });
}

export function drawDynamicLetter(
  ctx: CanvasRenderingContext2D,
  meta: DrawableLetter,
  body: Body,
  theme: ThemeId,
  now: number,
): void {
  drawLetterToContext(ctx, meta, body.angle, theme, now, { glow: true });
}
