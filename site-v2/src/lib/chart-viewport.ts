// Reusable viewport math and pointer/wheel gestures for the price curves.
// Charts keep an x-window in context-k units; the y-domain is derived from the
// points visible inside that window so zooming into a narrow, expensive region
// rescales the vertical axis instead of flattening the curve against the top.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type PointerEventHandler,
} from "react";

export interface ChartView {
  xMin: number;
  xMax: number;
}

export interface ChartViewGeometry {
  /** SVG viewBox width. */
  width: number;
  /** SVG pixels before the plot starts. */
  padLeft: number;
  /** Plot width in SVG pixels. */
  plotW: number;
}

interface PointerPosition {
  x: number;
  y: number;
}

type Gesture =
  | {
      kind: "pan";
      pointerId: number;
      startX: number;
      startY: number;
      startView: ChartView;
      moved: boolean;
      tapContextK: number;
    }
  | {
      kind: "pinch";
      startDistance: number;
      startView: ChartView;
      anchorContextK: number;
    };

function finiteDomain(domainMax: number): number {
  return Number.isFinite(domainMax) && domainMax > 0 ? domainMax : 1;
}

function minimumSpan(domainMax: number): number {
  const domain = finiteDomain(domainMax);
  return Math.min(domain, Math.max(domain * 0.01, 1e-6));
}

export function fullChartView(domainMax: number): ChartView {
  return { xMin: 0, xMax: finiteDomain(domainMax) };
}

export function clampChartView(view: ChartView, domainMax: number): ChartView {
  const domain = finiteDomain(domainMax);
  const minSpan = minimumSpan(domain);
  let xMin = Number.isFinite(view.xMin) ? view.xMin : 0;
  let xMax = Number.isFinite(view.xMax) ? view.xMax : domain;
  if (xMax < xMin) [xMin, xMax] = [xMax, xMin];
  const rawSpan = xMax - xMin;
  // Keep the requested span when the window slides past an edge; truncating
  // one side would leave a zoom-out or pan only partially applied.
  const span = Math.max(minSpan, Math.min(domain, rawSpan));
  if (span >= domain) return { xMin: 0, xMax: domain };
  const clampedMin = Math.max(0, Math.min(domain - span, xMin));
  return { xMin: clampedMin, xMax: clampedMin + span };
}

/** Zoom around an anchor in context-k units. scale < 1 zooms in. */
export function zoomChartView(
  view: ChartView,
  domainMax: number,
  anchorX: number,
  scale: number,
): ChartView {
  const clamped = clampChartView(view, domainMax);
  const domain = finiteDomain(domainMax);
  const span = clamped.xMax - clamped.xMin;
  const nextSpan = Math.max(
    minimumSpan(domain),
    Math.min(domain, span * (Number.isFinite(scale) && scale > 0 ? scale : 1)),
  );
  if (Math.abs(nextSpan - span) < 1e-12) return clamped;
  const anchor = Math.max(0, Math.min(domain, Number.isFinite(anchorX) ? anchorX : (clamped.xMin + clamped.xMax) / 2));
  const ratio = span > 0 ? (anchor - clamped.xMin) / span : 0.5;
  const xMin = anchor - Math.max(0, Math.min(1, ratio)) * nextSpan;
  return clampChartView({ xMin, xMax: xMin + nextSpan }, domain);
}

/** Shift the x-window by deltaX context-k units, keeping its span. */
export function panChartView(view: ChartView, domainMax: number, deltaX: number): ChartView {
  const clamped = clampChartView(view, domainMax);
  const domain = finiteDomain(domainMax);
  const span = clamped.xMax - clamped.xMin;
  const requested = Number.isFinite(deltaX) ? clamped.xMin + deltaX : clamped.xMin;
  const xMin = Math.max(0, Math.min(domain - span, requested));
  return { xMin, xMax: xMin + span };
}

function interpolate(a: { x: number; y: number }, b: { x: number; y: number }, x: number): number {
  if (b.x === a.x) return a.y;
  return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
}

/**
 * Vertical range that follows the visible x-window. Includes interpolated
 * boundary values so a zoomed curve segment fills the plot from edge to edge.
 */
export function visibleYRange(
  series: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>,
  xMin: number,
  xMax: number,
  extras: ReadonlyArray<number | null | undefined> = [],
): { min: number; max: number } {
  const ys: number[] = [];
  for (const points of series) {
    for (let index = 0; index < points.length; index += 1) {
      const point = points[index];
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      if (point.x >= xMin && point.x <= xMax) ys.push(point.y);
      if (index > 0) {
        const previous = points[index - 1];
        if (previous.x < xMin && point.x > xMin) ys.push(interpolate(previous, point, xMin));
        if (previous.x < xMax && point.x > xMax) ys.push(interpolate(previous, point, xMax));
      }
    }
  }
  for (const value of extras) {
    if (typeof value === "number" && Number.isFinite(value)) ys.push(value);
  }
  if (ys.length === 0) return { min: 0, max: 1 };
  const rawMin = Math.min(...ys);
  const rawMax = Math.max(...ys);
  if (!(rawMax > rawMin)) {
    const pad = Math.max(Math.abs(rawMax) * 0.1, 1e-6);
    return { min: Math.max(0, rawMin - pad), max: rawMax + pad };
  }
  if (rawMin <= 0) return { min: 0, max: rawMax * 1.12 };
  const span = rawMax - rawMin;
  return {
    min: Math.max(0, rawMin - span * 0.1),
    max: rawMax + span * 0.08,
  };
}

export interface ChartViewportOptions {
  domainMax: number;
  /** Changing this key resets the view (model, metric or series identity). */
  resetKey: string;
  geometry: ChartViewGeometry;
  onTap?: (contextK: number, pointerType: string) => void;
  onHover?: (contextK: number | null) => void;
  onViewChange?: () => void;
}

export interface ChartViewport {
  view: ChartView;
  svgRef: (node: SVGSVGElement | null) => void;
  pointerHandlers: {
    onPointerDown: PointerEventHandler<SVGSVGElement>;
    onPointerMove: PointerEventHandler<SVGSVGElement>;
    onPointerUp: PointerEventHandler<SVGSVGElement>;
    onPointerCancel: PointerEventHandler<SVGSVGElement>;
    onPointerLeave: PointerEventHandler<SVGSVGElement>;
  };
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  canZoomIn: boolean;
  canZoomOut: boolean;
  dragging: boolean;
  zoomed: boolean;
}

export function useChartViewport({
  domainMax,
  resetKey,
  geometry,
  onTap,
  onHover,
  onViewChange,
}: ChartViewportOptions): ChartViewport {
  const [rawView, setRawView] = useState<ChartView>(() => fullChartView(domainMax));
  const view = useMemo(() => clampChartView(rawView, domainMax), [rawView, domainMax]);
  const viewRef = useRef(view);
  viewRef.current = view;
  const domainRef = useRef(domainMax);
  domainRef.current = domainMax;
  const geometryRef = useRef(geometry);
  geometryRef.current = geometry;
  const callbacksRef = useRef({ onTap, onHover, onViewChange });
  callbacksRef.current = { onTap, onHover, onViewChange };

  const [svgNode, setSvgNode] = useState<SVGSVGElement | null>(null);
  const svgRef = useCallback((node: SVGSVGElement | null) => {
    setSvgNode(node);
  }, []);

  const pointersRef = useRef<Map<number, PointerPosition>>(new Map());
  const gestureRef = useRef<Gesture | null>(null);
  const [dragging, setDragging] = useState(false);

  const applyView = useCallback((next: ChartView) => {
    const clamped = clampChartView(next, domainRef.current);
    viewRef.current = clamped;
    setRawView(clamped);
    callbacksRef.current.onViewChange?.();
  }, []);

  useEffect(() => {
    pointersRef.current.clear();
    gestureRef.current = null;
    setDragging(false);
    applyView(fullChartView(domainRef.current));
    // resetKey is the explicit view-identity signal; domainMax covers a
    // resized domain for the same model.
  }, [resetKey, domainMax, applyView]);

  const contextFromClientX = useCallback(
    (clientX: number, activeView: ChartView): { contextK: number; inside: boolean } => {
      const node = svgNode;
      if (!node) return { contextK: activeView.xMin, inside: false };
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0) return { contextK: activeView.xMin, inside: false };
      const geom = geometryRef.current;
      const svgX = ((clientX - rect.left) / rect.width) * geom.width;
      const fraction = geom.plotW > 0 ? (svgX - geom.padLeft) / geom.plotW : 0;
      const clamped = Math.max(0, Math.min(1, fraction));
      return {
        contextK: activeView.xMin + clamped * (activeView.xMax - activeView.xMin),
        inside: fraction >= 0 && fraction <= 1,
      };
    },
    [svgNode],
  );

  const svgDeltaRatio = useCallback(
    (clientDelta: number): number => {
      const node = svgNode;
      if (!node) return 0;
      const rect = node.getBoundingClientRect();
      const geom = geometryRef.current;
      if (rect.width <= 0 || geom.plotW <= 0) return 0;
      return (clientDelta * (geom.width / rect.width)) / geom.plotW;
    },
    [svgNode],
  );

  useEffect(() => {
    if (!svgNode) return;
    const handleWheel = (event: WheelEvent) => {
      const currentView = viewRef.current;
      const { inside, contextK } = contextFromClientX(event.clientX, currentView);
      if (!inside) return;
      event.preventDefault();
      const delta = Math.max(-120, Math.min(120, event.deltaY));
      const factor = Math.exp(delta * 0.0025);
      applyView(zoomChartView(currentView, domainRef.current, contextK, factor));
      callbacksRef.current.onHover?.(null);
    };
    svgNode.addEventListener("wheel", handleWheel, { passive: false });
    return () => svgNode.removeEventListener("wheel", handleWheel);
  }, [svgNode, contextFromClientX, applyView]);

  const handlePointerDown = useCallback<PointerEventHandler<SVGSVGElement>>(
    (event: ReactPointerEvent<SVGSVGElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!domainRef.current) return;
      const pointers = pointersRef.current;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort; gestures still work over the chart.
      }
      if (pointers.size === 1) {
        const tapContextK = contextFromClientX(event.clientX, viewRef.current).contextK;
        gestureRef.current = {
          kind: "pan",
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startView: viewRef.current,
          moved: false,
          tapContextK,
        };
        setDragging(true);
      } else if (pointers.size === 2) {
        const [first, second] = [...pointers.values()].slice(0, 2);
        const distance = Math.hypot(first.x - second.x, first.y - second.y);
        const midpointX = (first.x + second.x) / 2;
        gestureRef.current = {
          kind: "pinch",
          startDistance: distance,
          startView: viewRef.current,
          anchorContextK: contextFromClientX(midpointX, viewRef.current).contextK,
        };
        setDragging(true);
      }
    },
    [contextFromClientX],
  );

  const handlePointerMove = useCallback<PointerEventHandler<SVGSVGElement>>(
    (event: ReactPointerEvent<SVGSVGElement>) => {
      const pointers = pointersRef.current;
      if (pointers.has(event.pointerId)) {
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }
      const gesture = gestureRef.current;
      if (gesture && pointers.size >= 2) {
        if (gesture.kind !== "pinch") return;
        const [first, second] = [...pointers.values()].slice(0, 2);
        const distance = Math.hypot(first.x - second.x, first.y - second.y);
        if (distance > 0 && gesture.startDistance > 0) {
          const factor = gesture.startDistance / distance;
          applyView(
            zoomChartView(
              gesture.startView,
              domainRef.current,
              gesture.anchorContextK,
              factor,
            ),
          );
          callbacksRef.current.onHover?.(null);
        }
        return;
      }
      if (gesture && gesture.kind === "pan" && pointers.has(gesture.pointerId)) {
        const dx = event.clientX - gesture.startX;
        const dy = event.clientY - gesture.startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) gesture.moved = true;
        if (!gesture.moved) return;
        const span = gesture.startView.xMax - gesture.startView.xMin;
        const ratio = svgDeltaRatio(dx);
        applyView(panChartView(gesture.startView, domainRef.current, -ratio * span));
        callbacksRef.current.onHover?.(null);
        return;
      }
      if (event.pointerType !== "touch") {
        const { contextK, inside } = contextFromClientX(event.clientX, viewRef.current);
        callbacksRef.current.onHover?.(inside ? contextK : null);
      }
    },
    [applyView, contextFromClientX, svgDeltaRatio],
  );

  const endPointer = useCallback(
    (event: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) => {
      const pointers = pointersRef.current;
      const hadPointer = pointers.delete(event.pointerId);
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore browsers that drop capture on pointerup.
      }
      const gesture = gestureRef.current;
      if (pointers.size === 0) {
        gestureRef.current = null;
        setDragging(false);
        if (!cancelled && hadPointer && gesture && gesture.kind === "pan" && gesture.pointerId === event.pointerId && !gesture.moved) {
          callbacksRef.current.onTap?.(gesture.tapContextK, event.pointerType || "mouse");
        } else if (!cancelled && event.pointerType !== "touch") {
          const { contextK, inside } = contextFromClientX(event.clientX, viewRef.current);
          callbacksRef.current.onHover?.(inside ? contextK : null);
        }
      } else if (pointers.size === 1) {
        gestureRef.current = null;
        setDragging(false);
      }
    },
    [contextFromClientX],
  );

  const handlePointerUp = useCallback<PointerEventHandler<SVGSVGElement>>(
    (event) => endPointer(event, false),
    [endPointer],
  );
  const handlePointerCancel = useCallback<PointerEventHandler<SVGSVGElement>>(
    (event) => endPointer(event, true),
    [endPointer],
  );
  const handlePointerLeave = useCallback<PointerEventHandler<SVGSVGElement>>(
    (event) => {
      if (event.pointerType === "touch" && pointersRef.current.size > 0) return;
      if (pointersRef.current.size > 0) return;
      callbacksRef.current.onHover?.(null);
    },
    [],
  );

  const canZoomIn = view.xMax - view.xMin > minimumSpan(domainMax) * (1 + 1e-6);
  const canZoomOut = view.xMin > 1e-9 || view.xMax < finiteDomain(domainMax) - 1e-9;
  const zoomed = canZoomOut;

  const zoomIn = useCallback(() => {
    const current = viewRef.current;
    applyView(zoomChartView(current, domainRef.current, (current.xMin + current.xMax) / 2, 0.75));
    callbacksRef.current.onHover?.(null);
  }, [applyView]);
  const zoomOut = useCallback(() => {
    const current = viewRef.current;
    applyView(zoomChartView(current, domainRef.current, (current.xMin + current.xMax) / 2, 1 / 0.75));
    callbacksRef.current.onHover?.(null);
  }, [applyView]);
  const resetView = useCallback(() => {
    applyView(fullChartView(domainRef.current));
    callbacksRef.current.onHover?.(null);
  }, [applyView]);

  return {
    view,
    svgRef,
    pointerHandlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerCancel,
      onPointerLeave: handlePointerLeave,
    },
    zoomIn,
    zoomOut,
    resetView,
    canZoomIn,
    canZoomOut,
    dragging,
    zoomed,
  };
}
