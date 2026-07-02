import {
  Body,
  Bodies,
  Composite,
  Engine,
  Events,
  World,
} from "matter-js";
import { useCallback, useEffect, useRef } from "react";
import {
  FONT_PRESETS,
  MAX_ACTIVE_FALLING,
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
  isLetterNearFloor,
  loadLetterSnapshot,
  normalizePosition,
  saveLetterSnapshot,
  shouldLoadAsStatic,
  type StoredLetter,
} from "../letterStorage";
import {
  depositSpawnGapMs,
  type DepositChar,
} from "../deposit";
import { drawDynamicLetter, LETTER_FONT_SIZE } from "../letterRender";
import { PileBitmap } from "../pileBitmap";
import { letterOpacity, uid } from "../utils";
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
  /** True after colliding with the floor or an existing pile letter. */
  landedOnSupport: boolean;
}

const FONT_SIZE = LETTER_FONT_SIZE;
const CHIME_COOLDOWN_MS = 90;
const SPAWN_TOP_PADDING = 24;
const SPAWN_HORIZONTAL_MARGIN_RATIO = 0.05;
const SPAWN_VERTICAL_SPREAD_RATIO = 0.38;
const RESIZE_SETTLE_MS = 350;
const SETTLE_FRAMES = 18;
const FAST_SETTLE_FRAMES = 6;
const SETTLE_ANGULAR_THRESHOLD = 0.05;
const PERSIST_DEBOUNCE_MS = 1500;
const MAX_CANVAS_DPR = 2;
const DEPOSIT_CANVAS_DPR = 1;
const DEPOSIT_DRAW_FRAME_SKIP = 2;
const BULK_PHYSICS_THRESHOLD = 6;
/** Skip falling↔falling collisions only above this count. */
const BULK_COLLISION_SKIP_THRESHOLD = 48;
const PHYSICS_HZ_NORMAL = 50;
const PHYSICS_HZ_BULK = 30;
const PHYSICS_HZ_HEAVY_BULK = 24;
const HEAVY_BULK_FALLING_THRESHOLD = 80;
const MAX_PHYSICS_STEP_MS = 1000 / 30;

const COLLISION_STATIC = 0x0001;
const COLLISION_DYNAMIC = 0x0002;
const COLLISION_FLOOR = 0x0004;

interface QueuedSpawn {
  char: string;
  fontId: FontPresetId;
  width: number;
  depositDarkness: number;
  createdAt: number;
}

const FONT_FAMILY = new Map<FontPresetId, string>(
  FONT_PRESETS.map((preset) => [preset.id, preset.family]),
);

const LETTER_BODY_OPTIONS = {
  restitution: 0.16,
  friction: 0.58,
  frictionStatic: 0.78,
  frictionAir: 0.065,
  density: 0.0034,
  render: { visible: false as const },
};

/** Lighter bodies during bulk — no chamfer, faster settle. */
const BULK_LETTER_BODY_OPTIONS = {
  restitution: 0.12,
  friction: 0.62,
  frictionStatic: 0.82,
  frictionAir: 0.09,
  density: 0.0028,
  render: { visible: false as const },
};

const FLOOR_COLLISION = {
  category: COLLISION_FLOOR,
  mask: COLLISION_DYNAMIC,
};

const DYNAMIC_COLLISION = {
  category: COLLISION_DYNAMIC,
  mask: COLLISION_STATIC | COLLISION_DYNAMIC | COLLISION_FLOOR,
};

/** Falling letters skip each other during heavy deposits — only hit pile/floor. */
const DYNAMIC_BULK_COLLISION = {
  category: COLLISION_DYNAMIC,
  mask: COLLISION_STATIC | COLLISION_FLOOR,
};

const STATIC_COLLISION = {
  category: COLLISION_STATIC,
  mask: COLLISION_DYNAMIC,
};

function countActiveFalling(bodies: Body[], letters: Map<string, LetterMeta>): number {
  let count = 0;
  for (const body of bodies) {
    const meta = letters.get(body.label);
    if (!meta || meta.removing || body.isStatic) continue;
    count += 1;
  }
  return count;
}

function isLandingCollision(
  bodyA: Body,
  bodyB: Body,
  letters: Map<string, LetterMeta>,
): boolean {
  const aMeta = letters.get(bodyA.label);
  const bMeta = letters.get(bodyB.label);
  const aIsDynamicLetter = Boolean(aMeta) && !bodyA.isStatic;
  const bIsDynamicLetter = Boolean(bMeta) && !bodyB.isStatic;
  const aIsPile = Boolean(aMeta) && bodyA.isStatic;
  const bIsPile = Boolean(bMeta) && bodyB.isStatic;

  return (
    (aIsDynamicLetter && (bIsPile || !bMeta)) ||
    (bIsDynamicLetter && (aIsPile || !aMeta))
  );
}

function applyDynamicCollisionFilter(body: Body): void {
  body.collisionFilter = DYNAMIC_COLLISION;
}

function applyStaticCollisionFilter(body: Body): void {
  body.collisionFilter = STATIC_COLLISION;
}

function isBulkPhysics(
  activeFalling: number,
  queueLength: number,
): boolean {
  return (
    activeFalling >= BULK_PHYSICS_THRESHOLD || queueLength > 0
  );
}

function isBulkCollisionSkip(
  activeFalling: number,
  queueLength: number,
): boolean {
  return (
    activeFalling >= BULK_COLLISION_SKIP_THRESHOLD || queueLength >= 80
  );
}

function isDepositActive(
  bodies: Body[],
  letters: Map<string, LetterMeta>,
  queueLength: number,
): boolean {
  return queueLength > 0 || countActiveFalling(bodies, letters) > 0;
}

function getPhysicsHz(activeFalling: number, bulk: boolean): number {
  if (!bulk) return PHYSICS_HZ_NORMAL;
  if (activeFalling > HEAVY_BULK_FALLING_THRESHOLD) {
    return PHYSICS_HZ_HEAVY_BULK;
  }
  return PHYSICS_HZ_BULK;
}

function getCanvasDpr(depositActive: boolean): number {
  if (depositActive) return DEPOSIT_CANVAS_DPR;
  return Math.min(window.devicePixelRatio, MAX_CANVAS_DPR);
}

function settleFrameTarget(
  bulk: boolean,
  nearFloor: boolean,
): number {
  if (bulk && nearFloor) return FAST_SETTLE_FRAMES;
  if (bulk) return SETTLE_FRAMES;
  return nearFloor ? FAST_SETTLE_FRAMES : SETTLE_FRAMES;
}

function applyDynamicCollisionMode(
  bodies: Body[],
  letters: Map<string, LetterMeta>,
  skipFallingPairs: boolean,
): void {
  const filter = skipFallingPairs ? DYNAMIC_BULK_COLLISION : DYNAMIC_COLLISION;
  for (const body of bodies) {
    if (!body.isStatic && letters.has(body.label)) {
      body.collisionFilter = filter;
    }
  }
}

function markLandingSupport(
  body: Body,
  other: Body,
  letters: Map<string, LetterMeta>,
): void {
  const meta = letters.get(body.label);
  if (!meta || body.isStatic) return;

  const otherMeta = letters.get(other.label);
  const otherIsPile = Boolean(otherMeta) && other.isStatic;
  const otherIsFloor = !otherMeta;

  if (otherIsPile || otherIsFloor) {
    meta.landedOnSupport = true;
  }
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
  const isStatic = shouldLoadAsStatic(letter);
  return {
    id: letter.id,
    char: letter.char,
    fontId: letter.fontId,
    createdAt: letter.createdAt,
    depositDarkness: letter.depositDarkness,
    settledAmount: isStatic ? Math.max(letter.settledAmount, 1) : 0,
    removing: false,
    nx: letter.nx,
    yAboveFloorNorm: letter.yAboveFloorNorm,
    settleFrames: isStatic ? SETTLE_FRAMES : 0,
    landedOnSupport: isStatic,
  };
}

function storedFromBody(
  body: Body,
  meta: LetterMeta,
): StoredLetter {
  // Meta coords are the source of truth. Re-normalizing from the body's pixel
  // position would bake in denormalizePosition's viewport clamping, corrupting
  // pile heights after a resize or zoom.
  return {
    id: meta.id,
    char: meta.char,
    angle: body.angle,
    fontId: meta.fontId,
    createdAt: meta.createdAt,
    depositDarkness: meta.depositDarkness,
    settledAmount: meta.settledAmount,
    nx: meta.nx,
    yAboveFloorNorm: meta.yAboveFloorNorm,
  };
}

function freezeBody(body: Body, meta: LetterMeta): void {
  Body.setVelocity(body, { x: 0, y: 0 });
  Body.setAngularVelocity(body, 0);
  Body.setStatic(body, true);
  applyStaticCollisionFilter(body);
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
  const lettersRef = useRef(new Map<string, LetterMeta>());
  const bodiesRef = useRef<Body[]>([]);
  const floorRef = useRef<Body | null>(null);
  const wallsRef = useRef<Body[]>([]);
  const lastChimeRef = useRef(0);
  const onCollisionRef = useRef(onCollision);
  const drawCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const lastDepositTokenRef = useRef(0);
  const spawnQueueRef = useRef<QueuedSpawn[]>([]);
  const lastSpawnAtRef = useRef(0);
  const spawnGapMsRef = useRef(depositSpawnGapMs(1));
  const depositCharsRef = useRef(depositChars);
  const persistTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const viewportRef = useRef(getViewportMetrics());
  const themeRef = useRef(theme);
  const bulkPhysicsRef = useRef(false);
  const bulkCollisionSkipRef = useRef(false);
  const lastPhysicsAtRef = useRef(performance.now());
  const pileBitmapRef = useRef(new PileBitmap());
  const deferPersistRef = useRef(false);
  const drawFrameRef = useRef(0);
  const canvasDprRef = useRef(MAX_CANVAS_DPR);

  onCollisionRef.current = onCollision;
  depositCharsRef.current = depositChars;
  themeRef.current = theme;
  pileBitmapRef.current.setTheme(theme);

  const persistLetters = useCallback(() => {
    const payload = bodiesRef.current
      .map((body) => {
        const meta = lettersRef.current.get(body.label);
        if (!meta || meta.removing || !body.isStatic) return null;
        return storedFromBody(body, meta);
      })
      .filter((letter): letter is StoredLetter => letter !== null);

    saveLetterSnapshot(payload);
  }, []);

  const schedulePersistLetters = useCallback(() => {
    if (deferPersistRef.current) return;
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      persistLetters();
    }, PERSIST_DEBOUNCE_MS);
  }, [persistLetters]);

  const flushPersistIfIdle = useCallback(() => {
    const queueLength = spawnQueueRef.current.length;
    const depositActive = isDepositActive(
      bodiesRef.current,
      lettersRef.current,
      queueLength,
    );
    if (!deferPersistRef.current || depositActive) return;

    deferPersistRef.current = false;
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    persistLetters();
  }, [persistLetters]);

  const collectStaticDrawables = useCallback(() => {
    const entries: Array<{ meta: LetterMeta; angle: number }> = [];
    for (const body of bodiesRef.current) {
      if (!body.isStatic) continue;
      const meta = lettersRef.current.get(body.label);
      if (!meta || meta.removing) continue;
      entries.push({ meta, angle: body.angle });
    }
    return entries;
  }, []);

  const resizeCanvas = useCallback((depositActive?: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawCtxRef.current = ctx;

    const metrics = getViewportMetrics();
    const active =
      depositActive ??
      isDepositActive(
        bodiesRef.current,
        lettersRef.current,
        spawnQueueRef.current.length,
      );
    const dpr = getCanvasDpr(active);

    const w = metrics.width;
    const h = metrics.height;

    // Setting canvas.width clears the buffer, so skip when nothing changed
    // (visual-viewport scroll events fire this without a size change).
    const unchanged =
      viewportRef.current.width === w &&
      viewportRef.current.height === h &&
      canvasDprRef.current === dpr &&
      canvas.width === Math.round(w * dpr);

    viewportRef.current = metrics;
    if (unchanged) return;

    canvasDprRef.current = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    pileBitmapRef.current.resize(w, h, dpr);
    pileBitmapRef.current.markDirty();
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
        collisionFilter: FLOOR_COLLISION,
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
      {
        isStatic: true,
        render: { visible: false },
        collisionFilter: FLOOR_COLLISION,
      },
    );
    const right = Bodies.rectangle(
      w + wallThickness / 2,
      h / 2,
      wallThickness,
      h * 2,
      {
        isStatic: true,
        render: { visible: false },
        collisionFilter: FLOOR_COLLISION,
      },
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
    const wasStatic = body.isStatic;
    meta.removing = true;
    Composite.remove(engine.world, body);
    lettersRef.current.delete(body.label);
    bodiesRef.current = bodiesRef.current.filter((b) => b !== body);
    if (wasStatic) {
      pileBitmapRef.current.markDirty();
    }
  }, []);

  const spawnQueuedLetter = useCallback((entry: QueuedSpawn) => {
    const engine = engineRef.current;
    if (!engine) return;

    const { x, y } = spawnPosition(entry.width);
    const { nx, yAboveFloorNorm } = normalizePosition(x, y);
    const impulse = randomSpawnImpulse();

    const id = uid();
    const activeFalling = countActiveFalling(
      bodiesRef.current,
      lettersRef.current,
    );
    const queueLength = spawnQueueRef.current.length;
    const bulk = isBulkPhysics(activeFalling, queueLength);
    const skipFallingPairs = isBulkCollisionSkip(activeFalling, queueLength);
    const bodyOptions = bulk ? BULK_LETTER_BODY_OPTIONS : LETTER_BODY_OPTIONS;
    const body = Bodies.rectangle(x, y, entry.width, LINE_HEIGHT, {
      label: id,
      ...bodyOptions,
      angle: (Math.random() - 0.5) * Math.PI * 0.85,
      collisionFilter: skipFallingPairs
        ? DYNAMIC_BULK_COLLISION
        : DYNAMIC_COLLISION,
    });

    Body.setVelocity(body, { x: impulse.vx, y: impulse.vy });
    Body.setAngularVelocity(body, impulse.angular);

    lettersRef.current.set(id, {
      id,
      char: entry.char,
      fontId: entry.fontId,
      createdAt: entry.createdAt,
      depositDarkness: entry.depositDarkness,
      settledAmount: 0,
      removing: false,
      nx,
      yAboveFloorNorm,
      settleFrames: 0,
      landedOnSupport: false,
    });

    Composite.add(engine.world, body);
    bodiesRef.current.push(body);
  }, []);

  const processSpawnQueue = useCallback(() => {
    const queue = spawnQueueRef.current;
    if (queue.length === 0) return;

    const now = performance.now();
    const gap = spawnGapMsRef.current;
    if (lastSpawnAtRef.current === 0) {
      lastSpawnAtRef.current = now - gap;
    }

    while (queue.length > 0) {
      if (now - lastSpawnAtRef.current < gap) break;

      const activeFalling = countActiveFalling(
        bodiesRef.current,
        lettersRef.current,
      );
      if (activeFalling >= MAX_ACTIVE_FALLING) break;

      const entry = queue.shift();
      if (!entry) break;

      spawnQueuedLetter(entry);
      lastSpawnAtRef.current += gap;
    }
  }, [spawnQueuedLetter]);

  const processSpawnQueueRef = useRef(processSpawnQueue);
  processSpawnQueueRef.current = processSpawnQueue;

  const deposit = useCallback(
    (chars: DepositChar[]) => {
      const engine = engineRef.current;
      const canvas = canvasRef.current;
      if (!engine || !canvas || chars.length === 0) return;

      spawnQueueRef.current = [];

      if (!drawCtxRef.current) {
        drawCtxRef.current = canvas.getContext("2d");
      }
      const measureCtx = drawCtxRef.current;
      if (!measureCtx) return;

      const now = Date.now();
      const entries: QueuedSpawn[] = chars.map((entry, charIndex) => {
        const fontFamily =
          FONT_FAMILY.get(entry.fontId) ?? FONT_PRESETS[0].family;
        return {
          char: entry.char,
          fontId: entry.fontId,
          width: measureChar(measureCtx, entry.char, fontFamily),
          depositDarkness:
            chars.length === 1 ? 1 : 1 - charIndex / (chars.length - 1),
          createdAt: now,
        };
      });

      for (let i = entries.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = entries[i]!;
        entries[i] = entries[j]!;
        entries[j] = tmp;
      }

      spawnQueueRef.current = entries;
      spawnGapMsRef.current = depositSpawnGapMs(entries.length);
      lastSpawnAtRef.current = 0;
      deferPersistRef.current = true;
      resizeCanvas(true);
      bulkPhysicsRef.current = isBulkPhysics(
        countActiveFalling(bodiesRef.current, lettersRef.current),
        entries.length,
      );
      bulkCollisionSkipRef.current = isBulkCollisionSkip(
        countActiveFalling(bodiesRef.current, lettersRef.current),
        entries.length,
      );
      applyDynamicCollisionMode(
        bodiesRef.current,
        lettersRef.current,
        bulkCollisionSkipRef.current,
      );
      processSpawnQueue();
    },
    [processSpawnQueue, resizeCanvas],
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
    engine.positionIterations = 4;
    engine.velocityIterations = 3;
    engine.constraintIterations = 1;
    engineRef.current = engine;

    resizeCanvas();

    const initialViewport = getViewportMetrics();
    const floor = Bodies.rectangle(
      initialViewport.width / 2,
      getFloorBodyCenterY(initialViewport.height),
      initialViewport.width + 200,
      FLOOR_BODY_HEIGHT,
      {
        isStatic: true,
        render: { visible: false },
        collisionFilter: FLOOR_COLLISION,
      },
    );
    floorRef.current = floor;
    Composite.add(engine.world, floor);
    rebuildBounds();

    const LETTERS_WIPE_FLAG = "sendiment-letters-wiped-2026-07-01g";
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
      if (shouldLoadAsStatic(letter)) {
        Body.setStatic(body, true);
        applyStaticCollisionFilter(body);
      } else {
        applyDynamicCollisionFilter(body);
      }

      const meta = metaFromStored(letter);
      lettersRef.current.set(letter.id, meta);
      bodiesRef.current.push(body);
      Composite.add(engine.world, body);
    }

    const loadNow = Date.now();
    pileBitmapRef.current.sync(
      collectStaticDrawables(),
      themeRef.current,
      loadNow,
    );

    Events.on(engine, "collisionStart", (event) => {
      const queueLength = spawnQueueRef.current.length;
      const playChimes = queueLength === 0;
      const now = performance.now();
      const activeFalling = countActiveFalling(
        bodiesRef.current,
        lettersRef.current,
      );
      const bulkDeposit = activeFalling >= BULK_PHYSICS_THRESHOLD;
      let chimePlayed = false;

      for (const { bodyA, bodyB } of event.pairs) {
        const aMeta = lettersRef.current.get(bodyA.label);
        const bMeta = lettersRef.current.get(bodyB.label);
        const aIsLetter = Boolean(aMeta);
        const bIsLetter = Boolean(bMeta);

        if (aIsLetter && !bodyA.isStatic) {
          markLandingSupport(bodyA, bodyB, lettersRef.current);
        }
        if (bIsLetter && !bodyB.isStatic) {
          markLandingSupport(bodyB, bodyA, lettersRef.current);
        }

        if (!bulkDeposit) {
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
        }

        if (!playChimes) {
          continue;
        }

        if (chimePlayed || now - lastChimeRef.current < CHIME_COOLDOWN_MS) {
          continue;
        }

        if (!aIsLetter && !bIsLetter) continue;

        if (
          bulkDeposit &&
          !isLandingCollision(bodyA, bodyB, lettersRef.current)
        ) {
          continue;
        }

        const aSpeed = bodyA.isStatic ? 0 : bodyA.speed;
        const bSpeed = bodyB.isStatic ? 0 : bodyB.speed;
        if (aSpeed > 0.4 || bSpeed > 0.4) {
          lastChimeRef.current = now;
          onCollisionRef.current();
          chimePlayed = true;
        }
      }
    });

    let saveTimer = 0;
    Events.on(engine, "afterUpdate", () => {
      const now = Date.now();
      let shouldPersist = false;
      const activeFalling = countActiveFalling(
        bodiesRef.current,
        lettersRef.current,
      );
      const queueLength = spawnQueueRef.current.length;
      const bulk = isBulkPhysics(activeFalling, queueLength);
      const skipFallingPairs = isBulkCollisionSkip(activeFalling, queueLength);

      if (skipFallingPairs !== bulkCollisionSkipRef.current) {
        bulkCollisionSkipRef.current = skipFallingPairs;
        applyDynamicCollisionMode(
          bodiesRef.current,
          lettersRef.current,
          skipFallingPairs,
        );
      }

      bulkPhysicsRef.current = bulk;

      const heavyBulk = bulk && activeFalling > HEAVY_BULK_FALLING_THRESHOLD;
      engine.positionIterations = heavyBulk ? 3 : bulk ? 3 : 4;
      engine.velocityIterations = heavyBulk ? 2 : bulk ? 2 : 3;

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
        const nearFloor = isLetterNearFloor(meta.yAboveFloorNorm);
        const canSettle = meta.landedOnSupport || nearFloor;

        if (
          canSettle &&
          speed < SETTLE_VELOCITY_THRESHOLD &&
          angularSpeed < SETTLE_ANGULAR_THRESHOLD
        ) {
          meta.settledAmount = Math.min(
            1,
            meta.settledAmount + SETTLE_COLOR_LERP,
          );
          meta.settleFrames += 1;

          const normalized = normalizePosition(
            body.position.x,
            body.position.y,
          );
          meta.nx = normalized.nx;
          meta.yAboveFloorNorm = normalized.yAboveFloorNorm;

          const settleTarget = settleFrameTarget(bulk, nearFloor);

          if (meta.settleFrames >= settleTarget) {
            const angle = body.angle;
            freezeBody(body, meta);
            pileBitmapRef.current.appendLetter(
              meta,
              angle,
              themeRef.current,
              now,
            );
            shouldPersist = true;
          }
        } else {
          meta.settleFrames = 0;
          const normalized = normalizePosition(
            body.position.x,
            body.position.y,
          );
          meta.nx = normalized.nx;
          meta.yAboveFloorNorm = normalized.yAboveFloorNorm;
        }
      }

      saveTimer += 1;
      if (shouldPersist) {
        schedulePersistLetters();
      } else if (!deferPersistRef.current && saveTimer % 600 === 0) {
        schedulePersistLetters();
      }
    });

    const stepPhysics = (now: number) => {
      const activeFalling = countActiveFalling(
        bodiesRef.current,
        lettersRef.current,
      );
      const queueLength = spawnQueueRef.current.length;
      if (activeFalling === 0 && queueLength === 0) {
        lastPhysicsAtRef.current = now;
        return;
      }

      const bulk = isBulkPhysics(activeFalling, queueLength);
      const hz = getPhysicsHz(activeFalling, bulk);
      const stepMs = 1000 / hz;
      const elapsed = now - lastPhysicsAtRef.current;
      if (elapsed < stepMs) return;

      Engine.update(engine, Math.min(elapsed, MAX_PHYSICS_STEP_MS));
      lastPhysicsAtRef.current = now;
    };

    const draw = () => {
      const nowPerf = performance.now();
      stepPhysics(nowPerf);
      processSpawnQueueRef.current();

      const queueLength = spawnQueueRef.current.length;
      const depositActive = isDepositActive(
        bodiesRef.current,
        lettersRef.current,
        queueLength,
      );

      flushPersistIfIdle();
      if (!depositActive && canvasDprRef.current < getCanvasDpr(false)) {
        resizeCanvas(false);
      }

      const canvas = canvasRef.current;
      const ctx = drawCtxRef.current;
      if (!canvas || !ctx) {
        rafRef.current = window.requestAnimationFrame(draw);
        return;
      }

      const { width: w, height: h } = getViewportMetrics();
      const { width: cw, height: ch } = viewportRef.current;
      const targetDpr = getCanvasDpr(depositActive);

      if (
        cw !== w ||
        ch !== h ||
        canvas.style.width !== `${w}px` ||
        Math.abs(canvasDprRef.current - targetDpr) > 0.01
      ) {
        resizeCanvas(depositActive);
      }

      if (depositActive) {
        drawFrameRef.current += 1;
        if (drawFrameRef.current % DEPOSIT_DRAW_FRAME_SKIP !== 0) {
          rafRef.current = window.requestAnimationFrame(draw);
          return;
        }
      } else {
        drawFrameRef.current = 0;
      }

      const now = Date.now();
      pileBitmapRef.current.setTheme(themeRef.current);
      pileBitmapRef.current.sync(
        collectStaticDrawables(),
        themeRef.current,
        now,
      );

      ctx.clearRect(0, 0, w, h);
      pileBitmapRef.current.blit(ctx, w, h);

      for (const body of bodiesRef.current) {
        if (body.isStatic) continue;
        const meta = lettersRef.current.get(body.label);
        if (!meta || meta.removing) continue;
        if (letterOpacity(meta.createdAt, now) <= 0.01) continue;
        drawDynamicLetter(ctx, meta, body, themeRef.current, now);
      }

      rafRef.current = window.requestAnimationFrame(draw);
    };

    rafRef.current = window.requestAnimationFrame(draw);

    let resizeDebounceTimer: number | null = null;

    const onResize = () => {
      const depositActive = isDepositActive(
        bodiesRef.current,
        lettersRef.current,
        spawnQueueRef.current.length,
      );
      resizeCanvas(depositActive);

      // Keep the physics world in lockstep while letters are falling —
      // a debounced floor/wall update would let them land on stale bounds.
      if (depositActive) {
        updateWorldBounds();
        repositionLetters();
      }

      if (resizeDebounceTimer !== null) {
        window.clearTimeout(resizeDebounceTimer);
      }

      resizeDebounceTimer = window.setTimeout(() => {
        resizeDebounceTimer = null;
        updateWorldBounds();
        repositionLetters();
        pileBitmapRef.current.markDirty();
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
      spawnQueueRef.current = [];
      persistLetters();
      World.clear(engine.world, false);
      Engine.clear(engine);
      engineRef.current = null;
      drawCtxRef.current = null;
    };
  }, [
    collectStaticDrawables,
    flushPersistIfIdle,
    persistLetters,
    rebuildBounds,
    removeLetter,
    resizeCanvas,
    schedulePersistLetters,
    updateWorldBounds,
  ]);

  useEffect(() => {
    themeRef.current = theme;
    pileBitmapRef.current.setTheme(theme);
  }, [theme]);

  return { canvasRef };
}
