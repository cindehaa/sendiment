import {
  Body,
  Bodies,
  Composite,
  Engine,
  Events,
  Runner,
  World,
} from "matter-js";
import { useCallback, useEffect, useRef } from "react";
import {
  FONT_PRESETS,
  SETTLE_COLOR_LERP,
  SETTLE_VELOCITY_THRESHOLD,
  type FontPresetId,
} from "../constants";
import {
  denormalizePosition,
  FLOOR_BODY_HEIGHT,
  getFloorBodyCenterY,
  LINE_HEIGHT,
  clearLetterStorage,
  loadLetterSnapshot,
  normalizePosition,
  saveLetterSnapshot,
  type StoredLetter,
} from "../letterStorage";
import type { DepositChar } from "../deposit";
import { letterColor, letterGlowStrength, letterOpacity, uid } from "../utils";
import type { ThemeId } from "../theme";
import { getViewportMetrics } from "../viewport";

export interface LetterMeta {
  id: string;
  char: string;
  fontId: FontPresetId;
  createdAt: number;
  depositDarkness: number;
  settledAmount: number;
  removing: boolean;
  nx: number;
  yAboveFloorNorm: number;
  settleFrames: number;
}

const FONT_SIZE = 18;
const CHIME_COOLDOWN_MS = 90;
const SPAWN_TOP_PADDING = 24;
const SPAWN_HORIZONTAL_MARGIN_RATIO = 0.05;
const SPAWN_VERTICAL_SPREAD_RATIO = 0.38;
const SPAWN_STAGGER_MS = 55;
const SPAWN_STAGGER_JITTER_MS = 120;
const SPAWN_BATCH_MAX_MS = 5000;
const RESIZE_SETTLE_MS = 350;
const SETTLE_FRAMES = 45;
const SETTLE_ANGULAR_THRESHOLD = 0.05;
const PERSIST_DEBOUNCE_MS = 1500;
const MAX_CANVAS_DPR = 2;

const FONT_FAMILY = new Map<FontPresetId, string>(
  FONT_PRESETS.map((preset) => [preset.id, preset.family]),
);

const LETTER_BODY_OPTIONS = {
  chamfer: { radius: 2 },
  restitution: 0.16,
  friction: 0.58,
  frictionStatic: 0.78,
  frictionAir: 0.055,
  density: 0.0034,
  render: { visible: false as const },
};

function spawnDelayMs(releaseIndex: number, count: number): number {
  if (count <= 1) return 0;

  const batchSpan = Math.min(
    (count - 1) * SPAWN_STAGGER_MS,
    SPAWN_BATCH_MAX_MS,
  );
  const base = (releaseIndex / (count - 1)) * batchSpan;
  const jitter = Math.random() * SPAWN_STAGGER_JITTER_MS;

  return Math.min(Math.round(base + jitter), SPAWN_BATCH_MAX_MS);
}

function shuffleIndices(count: number): number[] {
  const indices = Array.from({ length: count }, (_, index) => index);
  for (let i = indices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = indices[i]!;
    indices[i] = indices[j]!;
    indices[j] = tmp;
  }
  return indices;
}

function spawnPosition(bodyWidth: number): { x: number; y: number } {
  const { width: viewportW, height: viewportH } = getViewportMetrics();
  const margin = viewportW * SPAWN_HORIZONTAL_MARGIN_RATIO;
  const minX = margin + bodyWidth / 2;
  const maxX = viewportW - margin - bodyWidth / 2;
  const x = minX + Math.random() * (maxX - minX);

  const topZone = viewportH * SPAWN_VERTICAL_SPREAD_RATIO;
  const y =
    SPAWN_TOP_PADDING + LINE_HEIGHT / 2 + Math.random() * topZone;

  return { x, y };
}

function randomSpawnImpulse(): { vx: number; vy: number; angular: number } {
  return {
    vx: (Math.random() - 0.5) * 3.2,
    vy: 0.4 + Math.random() * 1.4,
    angular: (Math.random() - 0.5) * 0.35,
  };
}

function measureChar(
  ctx: CanvasRenderingContext2D,
  char: string,
  fontFamily: string,
): number {
  ctx.font = `500 ${FONT_SIZE}px ${fontFamily}`;
  return Math.max(ctx.measureText(char).width, FONT_SIZE * 0.35);
}

function metaFromStored(letter: StoredLetter): LetterMeta {
  return {
    id: letter.id,
    char: letter.char,
    fontId: letter.fontId,
    createdAt: letter.createdAt,
    depositDarkness: letter.depositDarkness,
    settledAmount: letter.settledAmount,
    removing: false,
    nx: letter.nx,
    yAboveFloorNorm: letter.yAboveFloorNorm,
    settleFrames: SETTLE_FRAMES,
  };
}

function storedFromBody(
  body: Body,
  meta: LetterMeta,
): StoredLetter {
  const { nx, yAboveFloorNorm } = normalizePosition(
    body.position.x,
    body.position.y,
  );

  meta.nx = nx;
  meta.yAboveFloorNorm = yAboveFloorNorm;

  return {
    id: meta.id,
    char: meta.char,
    angle: body.angle,
    fontId: meta.fontId,
    createdAt: meta.createdAt,
    depositDarkness: meta.depositDarkness,
    settledAmount: meta.settledAmount,
    nx,
    yAboveFloorNorm,
  };
}

function freezeBody(body: Body, meta: LetterMeta): void {
  Body.setVelocity(body, { x: 0, y: 0 });
  Body.setAngularVelocity(body, 0);
  Body.setStatic(body, true);
  meta.settledAmount = 1;
  meta.settleFrames = SETTLE_FRAMES;
}

interface PhysicsWorldProps {
  depositToken: number;
  depositChars: DepositChar[];
  theme: ThemeId;
  onCollision: () => void;
}

export function usePhysicsWorld({
  depositToken,
  depositChars,
  theme,
  onCollision,
}: PhysicsWorldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const runnerRef = useRef<Runner | null>(null);
  const lettersRef = useRef(new Map<string, LetterMeta>());
  const bodiesRef = useRef<Body[]>([]);
  const floorRef = useRef<Body | null>(null);
  const wallsRef = useRef<Body[]>([]);
  const lastChimeRef = useRef(0);
  const onCollisionRef = useRef(onCollision);
  const drawCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const lastDepositTokenRef = useRef(0);
  const spawnTimersRef = useRef<number[]>([]);
  const depositCharsRef = useRef(depositChars);
  const persistTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const viewportRef = useRef(getViewportMetrics());
  const themeRef = useRef(theme);

  onCollisionRef.current = onCollision;
  depositCharsRef.current = depositChars;
  themeRef.current = theme;

  const persistLetters = useCallback(() => {
    const payload = bodiesRef.current
      .map((body) => {
        const meta = lettersRef.current.get(body.label);
        if (!meta || meta.removing) return null;
        return storedFromBody(body, meta);
      })
      .filter((letter): letter is StoredLetter => letter !== null);

    saveLetterSnapshot(payload);
  }, []);

  const schedulePersistLetters = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      persistLetters();
    }, PERSIST_DEBOUNCE_MS);
  }, [persistLetters]);

  const resizeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawCtxRef.current = ctx;

    const metrics = getViewportMetrics();
    const dpr = Math.min(window.devicePixelRatio, MAX_CANVAS_DPR);

    viewportRef.current = metrics;

    const w = metrics.width;
    const h = metrics.height;

    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }, []);

  const repositionLetters = useCallback(() => {
    for (const body of bodiesRef.current) {
      const meta = lettersRef.current.get(body.label);
      if (!meta || meta.removing) continue;

      const { x, y } = denormalizePosition(meta.nx, meta.yAboveFloorNorm);
      Body.setPosition(body, { x, y });
    }
  }, []);

  const updateWorldBounds = useCallback(() => {
    const engine = engineRef.current;
    const floor = floorRef.current;
    if (!engine || !floor) return;

    const { width: w, height: h } = getViewportMetrics();
    const floorCenterY = getFloorBodyCenterY(h);

    Body.setPosition(floor, { x: w / 2, y: floorCenterY });
    Body.setVertices(
      floor,
      Bodies.rectangle(w / 2, floorCenterY, w + 200, FLOOR_BODY_HEIGHT, {
        isStatic: true,
        render: { visible: false },
      }).vertices,
    );

    for (const wall of wallsRef.current) {
      Composite.remove(engine.world, wall);
    }

    const wallThickness = 60;
    const left = Bodies.rectangle(
      -wallThickness / 2,
      h / 2,
      wallThickness,
      h * 2,
      { isStatic: true, render: { visible: false } },
    );
    const right = Bodies.rectangle(
      w + wallThickness / 2,
      h / 2,
      wallThickness,
      h * 2,
      { isStatic: true, render: { visible: false } },
    );

    wallsRef.current = [left, right];
    Composite.add(engine.world, wallsRef.current);
  }, []);

  const rebuildBounds = useCallback(() => {
    resizeCanvas();
    updateWorldBounds();
    repositionLetters();
  }, [repositionLetters, resizeCanvas, updateWorldBounds]);

  const removeLetter = useCallback((body: Body) => {
    const engine = engineRef.current;
    if (!engine) return;
    const meta = lettersRef.current.get(body.label);
    if (!meta) return;
    meta.removing = true;
    Composite.remove(engine.world, body);
    lettersRef.current.delete(body.label);
    bodiesRef.current = bodiesRef.current.filter((b) => b !== body);
  }, []);

  const deposit = useCallback(
    (chars: DepositChar[]) => {
      const engine = engineRef.current;
      const canvas = canvasRef.current;
      if (!engine || !canvas || chars.length === 0) return;

      for (const timerId of spawnTimersRef.current) {
        window.clearTimeout(timerId);
      }
      spawnTimersRef.current = [];

      if (!drawCtxRef.current) {
        drawCtxRef.current = canvas.getContext("2d");
      }
      const measureCtx = drawCtxRef.current;
      if (!measureCtx) return;

      const widths = chars.map((entry) => {
        const fontFamily =
          FONT_FAMILY.get(entry.fontId) ?? FONT_PRESETS[0].family;
        return measureChar(measureCtx, entry.char, fontFamily);
      });
      const now = Date.now();
      const spawnOrder = shuffleIndices(chars.length);
      let pendingSpawns = chars.length;

      spawnOrder.forEach((charIndex, releaseIndex) => {
        const { char, fontId: charFontId } = chars[charIndex]!;
        const width = widths[charIndex]!;
        const delay = spawnDelayMs(releaseIndex, chars.length);

        const timerId = window.setTimeout(() => {
          if (!engineRef.current) return;

          const { x, y } = spawnPosition(width);
          const { nx, yAboveFloorNorm } = normalizePosition(x, y);
          const impulse = randomSpawnImpulse();

          const id = uid();
          const body = Bodies.rectangle(x, y, width, LINE_HEIGHT, {
            label: id,
            ...LETTER_BODY_OPTIONS,
            angle: (Math.random() - 0.5) * Math.PI * 0.85,
          });

          Body.setVelocity(body, { x: impulse.vx, y: impulse.vy });
          Body.setAngularVelocity(body, impulse.angular);

          const depositDarkness =
            chars.length === 1
              ? 1
              : 1 - charIndex / (chars.length - 1);

          lettersRef.current.set(id, {
            id,
            char,
            fontId: charFontId,
            createdAt: now,
            depositDarkness,
            settledAmount: 0,
            removing: false,
            nx,
            yAboveFloorNorm,
            settleFrames: 0,
          });

          Composite.add(engine.world, body);
          bodiesRef.current.push(body);

          pendingSpawns -= 1;
          if (pendingSpawns === 0) {
            schedulePersistLetters();
          }
        }, delay);

        spawnTimersRef.current.push(timerId);
      });
    },
    [schedulePersistLetters],
  );

  useEffect(() => {
    if (depositToken === 0 || depositToken === lastDepositTokenRef.current) {
      return;
    }
    lastDepositTokenRef.current = depositToken;
    deposit(depositCharsRef.current);
  }, [deposit, depositToken]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = Engine.create({
      gravity: { x: 0, y: 1.15 },
    });
    engine.enableSleeping = true;
    engineRef.current = engine;

    resizeCanvas();

    const initialViewport = getViewportMetrics();
    const floor = Bodies.rectangle(
      initialViewport.width / 2,
      getFloorBodyCenterY(initialViewport.height),
      initialViewport.width + 200,
      FLOOR_BODY_HEIGHT,
      { isStatic: true, render: { visible: false } },
    );
    floorRef.current = floor;
    Composite.add(engine.world, floor);
    rebuildBounds();

    const LETTERS_WIPE_FLAG = "sendiment-letters-wiped-2026-07-01d";
    if (!localStorage.getItem(LETTERS_WIPE_FLAG)) {
      clearLetterStorage();
      localStorage.setItem(LETTERS_WIPE_FLAG, "1");
    }
    const snapshot = loadLetterSnapshot();
    const measureCtx = canvas.getContext("2d");
    if (measureCtx) drawCtxRef.current = measureCtx;

    for (const letter of snapshot?.letters ?? []) {
      const fontFamily =
        FONT_FAMILY.get(letter.fontId) ?? FONT_PRESETS[0].family;
      const width = measureChar(measureCtx!, letter.char, fontFamily);
      const { x, y } = denormalizePosition(letter.nx, letter.yAboveFloorNorm);

      const body = Bodies.rectangle(x, y, width, LINE_HEIGHT, {
        label: letter.id,
        ...LETTER_BODY_OPTIONS,
        angle: letter.angle,
      });
      Body.setAngle(body, letter.angle);
      Body.setStatic(body, true);

      const meta = metaFromStored(letter);
      lettersRef.current.set(letter.id, meta);
      bodiesRef.current.push(body);
      Composite.add(engine.world, body);
    }

    Events.on(engine, "collisionStart", (event) => {
      const now = performance.now();
      let chimePlayed = false;

      for (const { bodyA, bodyB } of event.pairs) {
        const aMeta = lettersRef.current.get(bodyA.label);
        const bMeta = lettersRef.current.get(bodyB.label);
        const aIsLetter = Boolean(aMeta);
        const bIsLetter = Boolean(bMeta);

        if (aIsLetter && !bodyA.isStatic && bodyA.speed > 0.55) {
          Body.setAngularVelocity(
            bodyA,
            bodyA.angularVelocity + (Math.random() - 0.5) * 0.12,
          );
        }
        if (bIsLetter && !bodyB.isStatic && bodyB.speed > 0.55) {
          Body.setAngularVelocity(
            bodyB,
            bodyB.angularVelocity + (Math.random() - 0.5) * 0.12,
          );
        }

        if (chimePlayed || now - lastChimeRef.current < CHIME_COOLDOWN_MS) {
          continue;
        }

        if (!aIsLetter && !bIsLetter) continue;

        const aSpeed = bodyA.isStatic ? 0 : bodyA.speed;
        const bSpeed = bodyB.isStatic ? 0 : bodyB.speed;
        if (aSpeed > 0.4 || bSpeed > 0.4) {
          lastChimeRef.current = now;
          onCollisionRef.current();
          chimePlayed = true;
        }
      }
    });

    const runner = Runner.create();
    runnerRef.current = runner;
    Runner.run(runner, engine);

    let saveTimer = 0;
    Events.on(engine, "afterUpdate", () => {
      const now = Date.now();
      let shouldPersist = false;

      for (const body of bodiesRef.current) {
        const meta = lettersRef.current.get(body.label);
        if (!meta || meta.removing) continue;

        const opacity = letterOpacity(meta.createdAt, now);
        if (opacity <= 0.01) {
          removeLetter(body);
          shouldPersist = true;
          continue;
        }

        if (body.isStatic) continue;

        const speed = body.speed;
        const angularSpeed = Math.abs(body.angularVelocity);

        if (
          speed < SETTLE_VELOCITY_THRESHOLD &&
          angularSpeed < SETTLE_ANGULAR_THRESHOLD
        ) {
          meta.settledAmount = Math.min(
            1,
            meta.settledAmount + SETTLE_COLOR_LERP,
          );
          meta.settleFrames += 1;

          if (meta.settleFrames >= SETTLE_FRAMES) {
            freezeBody(body, meta);
            shouldPersist = true;
          }
        } else {
          meta.settleFrames = 0;
        }

        const normalized = normalizePosition(body.position.x, body.position.y);
        meta.nx = normalized.nx;
        meta.yAboveFloorNorm = normalized.yAboveFloorNorm;
      }

      saveTimer += 1;
      if (shouldPersist || saveTimer % 300 === 0) {
        schedulePersistLetters();
      }
    });

    const draw = () => {
      const canvas = canvasRef.current;
      const ctx = drawCtxRef.current;
      if (canvas && ctx) {
    const { width: w, height: h } = getViewportMetrics();
        const { width: cw, height: ch } = viewportRef.current;

        if (cw !== w || ch !== h || canvas.style.width !== `${w}px`) {
          resizeCanvas();
        }

        ctx.clearRect(0, 0, w, h);

        const now = Date.now();
        for (const body of bodiesRef.current) {
          const meta = lettersRef.current.get(body.label);
          if (!meta || meta.removing) continue;

          const fontFamily =
            FONT_FAMILY.get(meta.fontId) ?? FONT_PRESETS[0].family;
          const color = letterColor(
            themeRef.current,
            meta.depositDarkness,
            meta.settledAmount,
          );
          const opacity = letterOpacity(meta.createdAt, now);
          const alpha = opacity * (0.65 + meta.depositDarkness * 0.35);
          if (alpha <= 0.01) continue;

          const { x, y } = denormalizePosition(meta.nx, meta.yAboveFloorNorm);
          const glowStrength = letterGlowStrength(
            themeRef.current,
            meta.settledAmount,
          );

          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(body.angle);
          ctx.font = `500 ${FONT_SIZE}px ${fontFamily}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";

          if (glowStrength > 0.01) {
            ctx.shadowColor = `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha * glowStrength})`;
            ctx.shadowBlur = 7;
          }

          ctx.fillStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`;
          ctx.fillText(meta.char, 0, 1);
          ctx.restore();
        }
      }

      rafRef.current = window.requestAnimationFrame(draw);
    };

    rafRef.current = window.requestAnimationFrame(draw);

    let resizeDebounceTimer: number | null = null;

    const onResize = () => {
      resizeCanvas();

      if (resizeDebounceTimer !== null) {
        window.clearTimeout(resizeDebounceTimer);
      }

      resizeDebounceTimer = window.setTimeout(() => {
        resizeDebounceTimer = null;
        updateWorldBounds();
        repositionLetters();
      }, RESIZE_SETTLE_MS);
    };

    window.addEventListener("resize", onResize);

    const visualViewport = window.visualViewport;
    if (visualViewport) {
      visualViewport.addEventListener("resize", onResize, { passive: true });
      visualViewport.addEventListener("scroll", onResize, { passive: true });
    }

    return () => {
      window.removeEventListener("resize", onResize);
      if (visualViewport) {
        visualViewport.removeEventListener("resize", onResize);
        visualViewport.removeEventListener("scroll", onResize);
      }
      if (resizeDebounceTimer !== null) {
        window.clearTimeout(resizeDebounceTimer);
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
      }
      for (const timerId of spawnTimersRef.current) {
        window.clearTimeout(timerId);
      }
      spawnTimersRef.current = [];
      persistLetters();
      Runner.stop(runner);
      World.clear(engine.world, false);
      Engine.clear(engine);
      engineRef.current = null;
      runnerRef.current = null;
      drawCtxRef.current = null;
    };
  }, [
    persistLetters,
    rebuildBounds,
    removeLetter,
    resizeCanvas,
    schedulePersistLetters,
    updateWorldBounds,
  ]);

  return { canvasRef };
}
