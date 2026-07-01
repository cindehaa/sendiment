export interface ViewportMetrics {
  width: number;
  height: number;
  offsetTop: number;
  offsetLeft: number;
}

/** Layout size used for physics and letter coordinates (visual viewport when available). */
export function getViewportMetrics(): ViewportMetrics {
  const vv = window.visualViewport;
  if (vv) {
    return {
      width: vv.width,
      height: vv.height,
      offsetTop: vv.offsetTop,
      offsetLeft: vv.offsetLeft,
    };
  }

  return {
    width: window.innerWidth,
    height: window.innerHeight,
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
