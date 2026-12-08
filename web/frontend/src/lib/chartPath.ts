/**
 * SVG path of a smooth curve through points, without overshoot (monotone cubic:
 * each tangent is the harmonic mean of the neighbouring slopes, 0 at a peak).
 * Used by the eval chart; coordinates are in the chart's 0-100 viewBox.
 */
export type Point = [x: number, y: number];

const round = (v: number) => Math.round(v * 100) / 100;

export function monotoneCurvePath(points: Point[]): string {
  if (points.length === 0) return '';
  const n = points.length - 1;
  const slopes = points.map((p, i) => {
    const before = i > 0 ? (p[1] - points[i - 1][1]) / (p[0] - points[i - 1][0]) : null;
    const after = i < n ? (points[i + 1][1] - p[1]) / (points[i + 1][0] - p[0]) : null;
    if (before === null) return after ?? 0;
    if (after === null) return before;
    return before * after <= 0 ? 0 : 2 / (1 / before + 1 / after);
  });
  let path = `M${round(points[0][0])},${round(points[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    const h = (bx - ax) / 3;
    path += ` C${round(ax + h)},${round(ay + slopes[i] * h)} ${round(bx - h)},${round(by - slopes[i + 1] * h)} ${round(bx)},${round(by)}`;
  }
  return path;
}
