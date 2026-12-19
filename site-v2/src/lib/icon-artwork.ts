// Shared geometry for custom icon backgrounds. The DOM preview and the export
// canvas both draw this same path so superellipse roundness stays identical.

export type IconBackgroundShape = "square" | "superellipse";

export const DEFAULT_CORNER_RADIUS = 30;

export function normalizeCornerRadius(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CORNER_RADIUS;
  return Math.max(0, Math.min(50, value));
}

/** Exponents from 2 (circle) through squircle (~5–8) to nearly square. */
export function superellipseExponent(cornerRadius: number): number {
  const radius = normalizeCornerRadius(cornerRadius);
  if (radius >= 50) return 2;
  if (radius <= 0) return 24;
  return 2 + 16 * Math.pow(1 - radius / 50, 1.5);
}

export interface ShapePoint {
  x: number;
  y: number;
}

export function backgroundShapePoints(
  size: number,
  shape: IconBackgroundShape,
  cornerRadius: number,
): ShapePoint[] {
  if (shape === "square" || normalizeCornerRadius(cornerRadius) <= 0) {
    return [
      { x: 0, y: 0 },
      { x: size, y: 0 },
      { x: size, y: size },
      { x: 0, y: size },
    ];
  }
  const exponent = superellipseExponent(cornerRadius);
  const center = size / 2;
  const radius = size / 2;
  const points: ShapePoint[] = [];
  const samples = 96;
  for (let index = 0; index < samples; index += 1) {
    const theta = (index / samples) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    points.push({
      x: center + radius * Math.sign(cos) * Math.pow(Math.abs(cos), 2 / exponent),
      y: center + radius * Math.sign(sin) * Math.pow(Math.abs(sin), 2 / exponent),
    });
  }
  return points;
}

export function backgroundShapePath(
  size: number,
  shape: IconBackgroundShape,
  cornerRadius: number,
): string {
  const points = backgroundShapePoints(size, shape, cornerRadius);
  return (
    points
      .map(
        (point, index) =>
          (index === 0 ? "M" : "L") + point.x.toFixed(2) + " " + point.y.toFixed(2),
      )
      .join(" ") + " Z"
  );
}

export function traceBackgroundShape(
  context: CanvasRenderingContext2D,
  size: number,
  shape: IconBackgroundShape,
  cornerRadius: number,
): void {
  const points = backgroundShapePoints(size, shape, cornerRadius);
  context.beginPath();
  points.forEach((point, index) => {
    if (index === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  });
  context.closePath();
}
