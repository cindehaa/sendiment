import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

const GLASS_FILTER_ID = "sendiment-glass-blur";

type BlurIntensity = "sm" | "md" | "lg" | "xl";
type ShadowIntensity = "none" | "xs" | "sm" | "md" | "lg" | "xl";
type GlowIntensity = "none" | "xs" | "sm" | "md" | "lg" | "xl";

const BLUR_PX: Record<BlurIntensity, number> = {
  sm: 6,
  md: 14,
  lg: 20,
  xl: 32,
};

const SHADOW_STYLES: Record<ShadowIntensity, string> = {
  none: "inset 0 0 0 0 rgba(255, 255, 255, 0)",
  xs: "inset 1px 1px 1px 0 rgba(255, 255, 255, 0.3), inset -1px -1px 1px 0 rgba(255, 255, 255, 0.3)",
  sm: "inset 2px 2px 2px 0 rgba(255, 255, 255, 0.35), inset -2px -2px 2px 0 rgba(255, 255, 255, 0.35)",
  md: "inset 3px 3px 3px 0 rgba(255, 255, 255, 0.45), inset -3px -3px 3px 0 rgba(255, 255, 255, 0.45)",
  lg: "inset 4px 4px 4px 0 rgba(255, 255, 255, 0.5), inset -4px -4px 4px 0 rgba(255, 255, 255, 0.5)",
  xl: "inset 6px 6px 6px 0 rgba(255, 255, 255, 0.55), inset -6px -6px 6px 0 rgba(255, 255, 255, 0.55)",
};

const GLOW_STYLES: Record<GlowIntensity, string> = {
  none: "0 4px 4px rgba(0, 0, 0, 0.05), 0 0 12px rgba(0, 0, 0, 0.05)",
  xs: "0 0 14px rgba(255, 255, 255, 0.14), 0 4px 12px rgba(0, 40, 80, 0.06)",
  sm: "0 0 20px rgba(255, 255, 255, 0.2), 0 0 40px rgba(255, 255, 255, 0.08), 0 6px 20px rgba(0, 40, 80, 0.08)",
  md: "0 0 26px rgba(255, 255, 255, 0.24), 0 0 52px rgba(255, 255, 255, 0.1), 0 8px 28px rgba(0, 40, 80, 0.1)",
  lg: "0 0 32px rgba(255, 255, 255, 0.28), 0 0 64px rgba(255, 255, 255, 0.12), 0 10px 32px rgba(0, 40, 80, 0.1)",
  xl: "0 0 40px rgba(255, 255, 255, 0.32), 0 0 80px rgba(255, 255, 255, 0.14), 0 12px 40px rgba(0, 40, 80, 0.1)",
};

const DRAG_ELASTIC = 0.3;

function isInteractiveDragTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest(
      "textarea, button, input, select, a, .font-picker, .icon-button",
    ),
  );
}

export interface LiquidGlassCardProps {
  children: ReactNode;
  className?: string;
  blurIntensity?: BlurIntensity;
  shadowIntensity?: ShadowIntensity;
  borderRadius?: string;
  glowIntensity?: GlowIntensity;
  draggable?: boolean;
  /** ui-layouts turbulence warp — off reads cleaner on light backgrounds */
  distortion?: boolean;
}

/** Liquid glass card — port of ui-layouts/uilayouts LiquidGlassCard (bend / face / edge layers). */
export function LiquidGlassCard({
  children,
  className = "",
  blurIntensity = "xl",
  borderRadius = "1.25rem",
  glowIntensity = "sm",
  shadowIntensity = "md",
  draggable = false,
  distortion = true,
}: LiquidGlassCardProps) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const blurPx = BLUR_PX[blurIntensity];
  const bendStyle: CSSProperties = {
    borderRadius,
    backdropFilter: `blur(${blurPx}px) saturate(1.45) brightness(1.08)`,
    WebkitBackdropFilter: `blur(${blurPx}px) saturate(1.45) brightness(1.08)`,
    ...(distortion ? { filter: `url(#${GLASS_FILTER_ID})` } : {}),
  };

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!draggable || isInteractiveDragTarget(event.target)) return;

      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: offset.x,
        originY: offset.y,
      };
      setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [draggable, offset.x, offset.y],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;

      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;

      setOffset({
        x: drag.originX + dx * DRAG_ELASTIC,
        y: drag.originY + dy * DRAG_ELASTIC,
      });
    },
    [],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;

      dragRef.current = null;
      setDragging(false);
      event.currentTarget.releasePointerCapture(event.pointerId);
    },
    [],
  );

  const cardClassName = [
    "liquid-glass-card",
    distortion ? "liquid-glass-card--distort" : "",
    draggable ? "liquid-glass-card--draggable" : "",
    dragging ? "liquid-glass-card--dragging" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <svg className="liquid-glass-filter" aria-hidden="true" width="0" height="0">
        {distortion ? (
          <defs>
            <filter
              id={GLASS_FILTER_ID}
              x="0"
              y="0"
              width="100%"
              height="100%"
              filterUnits="objectBoundingBox"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.003 0.007"
                numOctaves={1}
                result="turbulence"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="turbulence"
                scale={200}
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>
        ) : null}
      </svg>
      <div
        className={cardClassName}
        style={{
          borderRadius,
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
        onPointerDown={draggable ? handlePointerDown : undefined}
        onPointerMove={draggable ? handlePointerMove : undefined}
        onPointerUp={draggable ? handlePointerUp : undefined}
        onPointerCancel={draggable ? handlePointerUp : undefined}
      >
        <div
          className="liquid-glass-card__bend"
          style={bendStyle}
          aria-hidden="true"
        />
        <div
          className="liquid-glass-card__face"
          style={{ borderRadius, boxShadow: GLOW_STYLES[glowIntensity] }}
          aria-hidden="true"
        />
        <div
          className="liquid-glass-card__edge"
          style={{ borderRadius, boxShadow: SHADOW_STYLES[shadowIntensity] }}
          aria-hidden="true"
        />
        <div
          className="liquid-glass-card__content"
          onPointerDown={(event) => {
            if (isInteractiveDragTarget(event.target)) {
              event.stopPropagation();
            }
          }}
        >
          {children}
        </div>
      </div>
    </>
  );
}
