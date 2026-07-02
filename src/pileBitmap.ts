import { drawStaticLetter, type DrawableLetter } from "./letterRender";
import type { ThemeId } from "./theme";

export class PileBitmap {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private theme: ThemeId | null = null;
  private needsFullRebuild = true;

  markDirty(): void {
    this.needsFullRebuild = true;
  }

  resize(width: number, height: number, dpr: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));

    if (w === this.width && h === this.height && dpr === this.dpr && this.canvas) {
      return;
    }

    this.width = w;
    this.height = h;
    this.dpr = dpr;

    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
    }
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx = this.canvas.getContext("2d");
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.needsFullRebuild = true;
  }

  setTheme(theme: ThemeId): void {
    if (this.theme !== theme) {
      this.theme = theme;
      this.needsFullRebuild = true;
    }
  }

  appendLetter(
    meta: DrawableLetter,
    angle: number,
    theme: ThemeId,
    now: number,
  ): void {
    if (!this.ctx || !this.canvas) return;
    this.theme = theme;
    drawStaticLetter(this.ctx, meta, angle, theme, now);
  }

  rebuild(
    staticEntries: Array<{ meta: DrawableLetter; angle: number }>,
    theme: ThemeId,
    now: number,
  ): void {
    if (!this.ctx || !this.canvas) return;

    this.theme = theme;
    this.ctx.clearRect(0, 0, this.width, this.height);

    for (const { meta, angle } of staticEntries) {
      drawStaticLetter(this.ctx, meta, angle, theme, now);
    }

    this.needsFullRebuild = false;
  }

  sync(
    staticEntries: Array<{ meta: DrawableLetter; angle: number }>,
    theme: ThemeId,
    now: number,
  ): void {
    if (this.needsFullRebuild) {
      this.rebuild(staticEntries, theme, now);
    }
  }

  blit(target: CanvasRenderingContext2D, width: number, height: number): void {
    if (!this.canvas || this.canvas.width === 0 || this.canvas.height === 0) {
      return;
    }
    target.drawImage(this.canvas, 0, 0, width, height);
  }
}
