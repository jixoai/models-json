import { describe, expect, it } from "vitest";
import {
  DEFAULT_CORNER_RADIUS,
  backgroundShapePath,
  backgroundShapePoints,
  normalizeCornerRadius,
  superellipseExponent,
} from "./icon-artwork";

describe("icon background artwork", () => {
  it("normalizes corner radius and maps it to a superellipse exponent", () => {
    expect(normalizeCornerRadius(Number.NaN)).toBe(DEFAULT_CORNER_RADIUS);
    expect(normalizeCornerRadius(-10)).toBe(0);
    expect(normalizeCornerRadius(80)).toBe(50);
    expect(superellipseExponent(50)).toBe(2);
    expect(superellipseExponent(30)).toBeGreaterThan(2);
    expect(superellipseExponent(10)).toBeGreaterThan(superellipseExponent(30));
  });

  it("keeps a square background distinct from a superellipse and respects the radius", () => {
    expect(backgroundShapePoints(512, "square", 30)).toHaveLength(4);
    const squircle = backgroundShapePoints(100, "superellipse", 30);
    const circle = backgroundShapePoints(100, "superellipse", 50);
    expect(squircle.length).toBeGreaterThan(4);
    for (const point of squircle) {
      expect(point.x).toBeGreaterThanOrEqual(-1e-6);
      expect(point.x).toBeLessThanOrEqual(100 + 1e-6);
      expect(point.y).toBeGreaterThanOrEqual(-1e-6);
      expect(point.y).toBeLessThanOrEqual(100 + 1e-6);
    }
    // Radius 50% is a true circle touching the canvas edge midpoints.
    expect(circle.some((point) => Math.abs(point.x - 50) < 0.01 && point.y < 0.01)).toBe(true);
    expect(circle.some((point) => Math.abs(point.x - 100) < 0.01 && Math.abs(point.y - 50) < 0.01)).toBe(true);
    expect(backgroundShapePath(100, "superellipse", 30)).not.toBe(
      backgroundShapePath(100, "superellipse", 45),
    );
    expect(backgroundShapePath(100, "superellipse", 0)).not.toBe(
      backgroundShapePath(100, "superellipse", 30),
    );
  });
});
