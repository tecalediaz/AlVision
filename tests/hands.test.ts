import { describe, expect, it } from "vitest";
import { HandTracker, PinchState, pinchRatio, type RawHand, type Vec3 } from "../src/vision/hands";
import { OneEuro } from "../src/vision/one-euro";

/** Mano sintética: palma vertical, pulgar a `gap` (en unidades de palma) del índice. */
function hand(cx: number, cy: number, gap: number): RawHand {
  const pts: Vec3[] = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  pts[0] = { x: cx, y: cy + 0.1, z: 0 }; // muñeca
  pts[9] = { x: cx, y: cy, z: 0 }; // base del medio
  pts[8] = { x: cx + 0.02, y: cy - 0.08, z: 0 }; // punta índice
  pts[4] = { x: cx + 0.02 + gap * 0.1, y: cy - 0.08, z: 0 }; // punta pulgar
  return { landmarks: pts, handedness: "Right" };
}

const identity = (x: number, y: number) => ({ x: x * 1000, y: y * 1000 });

describe("pellizco", () => {
  it("relación invariante a la distancia de la cámara", () => {
    const near = hand(0.5, 0.5, 0.2);
    const far: RawHand = { landmarks: near.landmarks.map((p) => ({ x: 0.5 + (p.x - 0.5) / 2, y: 0.5 + (p.y - 0.5) / 2, z: 0 })) };
    expect(pinchRatio(far)).toBeCloseTo(pinchRatio(near), 6);
  });

  it("histéresis: no parpadea en el umbral", () => {
    const p = new PinchState();
    const seq = [0.9, 0.2, 0.2, 0.2, 0.36, 0.4, 0.36, 0.4, 0.38];
    const states = seq.map((r) => p.update(r));
    expect(states.slice(3)).toEqual([true, true, true, true, true, true]);
  });

  it("un solo cuadro ruidoso no activa el pellizco", () => {
    const p = new PinchState();
    expect([0.9, 0.9, 0.1, 0.9, 0.9].map((r) => p.update(r)).some(Boolean)).toBe(false);
  });
});

describe("seguimiento", () => {
  it("mantiene la identidad aunque el detector invierta el orden", () => {
    const t = new HandTracker();
    const a = t.update([hand(0.2, 0.5, 1), hand(0.8, 0.5, 1)], 0, identity);
    const b = t.update([hand(0.81, 0.5, 1), hand(0.21, 0.5, 1)], 33, identity);
    const left = (hs: typeof a) => hs.find((h) => h.points[9].x < 500)!.id;
    expect(left(b)).toBe(left(a));
  });

  it("tolera la pérdida breve de una mano", () => {
    const t = new HandTracker();
    t.update([hand(0.5, 0.5, 1)], 0, identity);
    const lost = t.update([], 100, identity);
    expect(lost).toHaveLength(1);
    expect(lost[0].stale).toBe(true);
    expect(t.update([], 400, identity)).toHaveLength(0);
  });
});

describe("One Euro", () => {
  it("suaviza el temblor en reposo", () => {
    const f = new OneEuro(1.2, 8);
    let maxDev = 0;
    for (let i = 0; i < 120; i++) {
      const noisy = 0.5 + (i % 2 ? 0.004 : -0.004);
      const y = f.filter(noisy, i / 60);
      if (i > 10) maxDev = Math.max(maxDev, Math.abs(y - 0.5));
    }
    expect(maxDev).toBeLessThan(0.002);
  });
});
