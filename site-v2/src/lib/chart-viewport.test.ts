import { describe, expect, it } from "vitest";
import {
  clampChartView,
  fullChartView,
  panChartView,
  visibleYRange,
  zoomChartView,
} from "@/lib/chart-viewport";

describe("chart viewport math", () => {
  it("clamps views into the domain and enforces a minimum span", () => {
    expect(fullChartView(1000)).toEqual({ xMin: 0, xMax: 1000 });
    expect(clampChartView({ xMin: -40, xMax: 1200 }, 1000)).toEqual({ xMin: 0, xMax: 1000 });
    expect(clampChartView({ xMin: 800, xMax: 200 }, 1000)).toEqual({ xMin: 200, xMax: 800 });

    const collapsed = clampChartView({ xMin: 500, xMax: 500 }, 1000);
    expect(collapsed.xMax - collapsed.xMin).toBeCloseTo(10, 6);
    expect(collapsed.xMin).toBeLessThanOrEqual(500);
    expect(collapsed.xMax).toBeGreaterThanOrEqual(500);

    const edgeCollapsed = clampChartView({ xMin: 0, xMax: 0 }, 1000);
    expect(edgeCollapsed.xMin).toBe(0);
    expect(edgeCollapsed.xMax).toBeCloseTo(10, 6);

    expect(clampChartView({ xMin: Number.NaN, xMax: Number.NaN }, 0)).toEqual({ xMin: 0, xMax: 1 });
  });

  it("zooms around an anchor while keeping the anchor's relative position", () => {
    const full = fullChartView(1000);
    const zoomed = zoomChartView(full, 1000, 250, 0.5);
    expect(zoomed).toEqual({ xMin: 125, xMax: 625 });
    // Anchor ratio is preserved: 250 is 25% into [0, 1000] -> 125..625.
    expect((250 - zoomed.xMin) / (zoomed.xMax - zoomed.xMin)).toBeCloseTo(0.25, 9);

    const zoomedOut = zoomChartView(zoomed, 1000, 375, 2);
    expect(zoomedOut).toEqual({ xMin: 0, xMax: 1000 });
  });

  it("stops zooming at the minimum span and ignores invalid scales", () => {
    const deep = zoomChartView(fullChartView(1000), 1000, 100, 1e-6);
    expect(deep.xMax - deep.xMin).toBeCloseTo(10, 6);
    expect(zoomChartView(deep, 1000, 100, 1e-6)).toEqual(deep);
    expect(zoomChartView(deep, 1000, 100, Number.NaN)).toEqual(deep);
    expect(zoomChartView(deep, 1000, 100, 0)).toEqual(deep);
  });

  it("clamps zoom translation against the domain edges", () => {
    const nearLeft = zoomChartView(fullChartView(1000), 1000, 0, 0.5);
    expect(nearLeft).toEqual({ xMin: 0, xMax: 500 });
    const nearRight = zoomChartView(fullChartView(1000), 1000, 1000, 0.5);
    expect(nearRight).toEqual({ xMin: 500, xMax: 1000 });
  });

  it("pans a zoomed window without changing its span and stops at domain edges", () => {
    const view = { xMin: 200, xMax: 600 };
    expect(panChartView(view, 1000, -50)).toEqual({ xMin: 150, xMax: 550 });
    expect(panChartView(view, 1000, 900)).toEqual({ xMin: 600, xMax: 1000 });
    expect(panChartView(view, 1000, -900)).toEqual({ xMin: 0, xMax: 400 });
    expect(panChartView(view, 1000, Number.NaN)).toEqual(view);
  });

  it("derives the adaptive y-range from visible points and boundary interpolation", () => {
    const curve = [
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 200 },
    ];
    const range = visibleYRange([curve], 50, 150);
    // Includes interpolated 50 at xMin and 150 at xMax; 10% lower / 8% upper pad.
    expect(range.min).toBeCloseTo(50 - 100 * 0.1, 9);
    expect(range.max).toBeCloseTo(150 + 100 * 0.08, 9);

    const zeroBased = visibleYRange([curve], 0, 100);
    expect(zeroBased.min).toBe(0);
    expect(zeroBased.max).toBeCloseTo(100 * 1.12, 9);

    const flat = visibleYRange([[{ x: 0, y: 4 }, { x: 1, y: 4 }]], 0, 1);
    expect(flat.min).toBeCloseTo(3.6, 9);
    expect(flat.max).toBeCloseTo(4.4, 9);

    const empty = visibleYRange([curve], 300, 400);
    expect(empty).toEqual({ min: 0, max: 1 });
  });

  it("includes marker extras in the visible y-range", () => {
    const curve = [
      { x: 0, y: 10 },
      { x: 100, y: 20 },
    ];
    const range = visibleYRange([curve], 0, 100, [50, null, Number.NaN]);
    expect(range.max).toBeGreaterThanOrEqual(50);
    expect(range.min).toBeCloseTo(6, 9);
    expect(range.max).toBeCloseTo(53.2, 9);
  });
});
