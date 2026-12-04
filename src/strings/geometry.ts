import type { Vec2 } from "../vision/hands";

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Distancia con signo de p a la recta AB (positivo a la izquierda de A→B). */
export function signedDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return (dx * (p.y - a.y) - dy * (p.x - a.x)) / len;
}

/** Parámetro t de la proyección de p sobre AB (0 en A, 1 en B). */
export function project(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  return ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
}

/** Distancia de p al segmento AB. */
export function segmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const t = Math.min(1, Math.max(0, project(p, a, b)));
  return dist(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
}

/**
 * Intersección de los segmentos PQ (movimiento del dedo) y AB (cuerda).
 * Devuelve el parámetro sobre AB o null.
 */
export function crossing(p: Vec2, q: Vec2, a: Vec2, b: Vec2): number | null {
  const rx = q.x - p.x;
  const ry = q.y - p.y;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const ax = a.x - p.x;
  const ay = a.y - p.y;
  const u = (ax * ry - ay * rx) / den; // sobre AB
  const t = (ax * sy - ay * sx) / den; // sobre PQ
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return u;
}
