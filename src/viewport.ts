export interface ViewportMetrics {
  width: number;
  height: number;
  offsetTop: number;
  offsetLeft: number;
}

/**
 * Layout size used for physics and letter coordinates (visual viewport when available).
 * Rounded to whole pixels — fractional visual-viewport sizes at zoom levels like
 * 110%/125% would otherwise never compare equal and cause resize thrash.
 */
export function getViewportMetrics(): ViewportMetrics {
  const vv = window.visualViewport;
  if (vv) {
    return {
      width: Math.max(1, Math.round(vv.width)),
      height: Math.max(1, Math.round(vv.height)),
      offsetTop: Math.round(vv.offsetTop),
      offsetLeft: Math.round(vv.offsetLeft),
    };
  }

  return {
    width: Math.max(1, window.innerWidth),
    height: Math.max(1, window.innerHeight),
    offsetTop: 0,
    offsetLeft: 0,
  };
}

export function syncViewportCssVars(): ViewportMetrics {
  const metrics = getViewportMetrics();
  const root = document.documentElement;

  root.style.setProperty("--viewport-width", `${metrics.width}px`);
  root.style.setProperty("--viewport-height", `${metrics.height}px`);
  root.style.setProperty("--viewport-offset-top", `${metrics.offsetTop}px`);
  root.style.setProperty("--viewport-offset-left", `${metrics.offsetLeft}px`);

  return metrics;
}

type ViewportListener = (metrics: ViewportMetrics) => void;

export function subscribeViewport(listener?: ViewportListener): () => void {
  const notify = () => {
    const metrics = syncViewportCssVars();
    listener?.(metrics);
  };

  notify();

  window.addEventListener("resize", notify, { passive: true });

  const vv = window.visualViewport;
  if (vv) {
    vv.addEventListener("resize", notify, { passive: true });
    vv.addEventListener("scroll", notify, { passive: true });
  }

  return () => {
    window.removeEventListener("resize", notify);
    if (vv) {
      vv.removeEventListener("resize", notify);
      vv.removeEventListener("scroll", notify);
    }
  };
}
