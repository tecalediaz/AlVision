import { describe, expect, it } from "vitest";
import { mulberry32 } from "../src/audio/dsp";
import { InteractionController, type InteractionEvent, type Pointer } from "../src/strings/interaction";
import type { LiveString } from "../src/strings/model";
import { HandTracker, PinchState, type RawHand, type Vec3 } from "../src/vision/hands";

/*
 * Precisión con ruido realista: MediaPipe tiembla ~2 px por punto a 720p.
 * Mano sintética con palma de ~110 px en una pantalla de 1280x720.
 */
const W = 1280;
const H = 720;
const toScreen = (x: number, y: number) => ({ x: x * W, y: y * H });

function gauss(rng: () => number): number {
  return Math.sqrt(-2 * Math.log(rng() + 1e-12)) * Math.cos(2 * Math.PI * rng());
}

/** Mano con la punta del índice en (tx, ty) px y el pulgar a `ratio` palmas. */
function hand(tx: number, ty: number, ratio: number, noisePx: number, rng: () => number): RawHand {
  const palm = 110;
  const n = () => (gauss(rng) * noisePx) / W;
  const nx = (px: number) => px / W;
  const ny = (py: number) => py / H;
  const pts: Vec3[] = Array.from({ length: 21 }, () => ({ x: nx(tx), y: ny(ty + palm), z: 0 }));
  pts[0] = { x: nx(tx), y: ny(ty + palm * 1.9), z: 0 }; // muñeca
  pts[9] = { x: nx(tx), y: ny(ty + palm * 0.9), z: 0 }; // base del medio
  pts[5] = { x: nx(tx - 40), y: ny(ty + palm * 0.9), z: 0 };
  pts[17] = { x: nx(tx + 40), y: ny(ty + palm * 0.9), z: 0 };
  pts[8] = { x: nx(tx), y: ny(ty), z: 0 }; // punta del índice
  // El pulgar se ubica debajo: el punto medio queda fijo si sólo cambia `ratio`.
  pts[4] = { x: nx(tx), y: ny(ty + ratio * palm * 0.9), z: 0 };
  for (const p of pts) {
    p.x += n();
    p.y += n() * (W / H);
  }
  return { landmarks: pts, handedness: "Right" };
}

describe("precisión del seguimiento", () => {
  it("en reposo la punta del índice tiembla bastante menos que el detector", () => {
    const rng = mulberry32(7);
    const t = new HandTracker();
    let se = 0;
    let n = 0;
    for (let i = 0; i < 240; i++) {
      const [h] = t.update([hand(640, 300, 1, 2, rng)], 1000 + (i * 1000) / 30, toScreen);
      if (i > 30) {
        se += (h.tip.x - 640) ** 2 + (h.tip.y - 300) ** 2;
        n++;
      }
    }
    const rms = Math.sqrt(se / n);
    // Ruido de entrada: 2 px por eje → ~2.8 px en 2D.
    expect(rms).toBeLessThan(2.0);
  });

  it("en un rasgueo rápido la punta no se atrasa más de unos píxeles", () => {
    const rng = mulberry32(3);
    const t = new HandTracker();
    let maxLag = 0;
    for (let i = 0; i < 60; i++) {
      const now = 1000 + (i * 1000) / 30;
      const ms = now - 1000;
      // Quieta 0.5 s y luego barrido vertical a 1200 px/s.
      const y = ms < 500 ? 150 : Math.min(600, 150 + 1.2 * (ms - 500));
      const [h] = t.update([hand(640, y, 1, 2, rng)], now, toScreen);
      if (ms > 500 && y < 600) maxLag = Math.max(maxLag, Math.abs(h.tip.y - y));
    }
    expect(maxLag).toBeLessThan(14);
  });

  it("con el pellizco ruidoso el extremo sigue a la mano en movimiento", () => {
    // Regresión: congelar el punto cuando la relación subía dejaba el extremo
    // clavado hasta 55 px atrás de la mano mientras se tendía la cuerda.
    for (const seed of [1, 2, 3, 4, 5]) {
      const rng = mulberry32(seed);
      const t = new HandTracker();
      let maxErr = 0;
      for (let i = 0; i < 75; i++) {
        const ms = (i * 1000) / 30;
        const x = 300 + 700 * Math.min(1, Math.max(0, (ms - 300) / 1000));
        const ratio = Math.max(0.05, 0.22 + (rng() * 2 - 1) * 0.15);
        // `hand` ubica la punta en (x, y); el punto de pellizco real queda debajo.
        const y = 300;
        const [h] = t.update([hand(x, y, ratio, 2, rng)], 1000 + ms, toScreen);
        const truth = { x, y: y + ratio * 110 * 0.45 };
        if (h.pinching && ms > 300) maxErr = Math.max(maxErr, Math.abs(h.pinchPoint.x - truth.x));
      }
      expect(maxErr, `semilla ${seed}`).toBeLessThan(9);
    }
  });
});

describe("pellizco", () => {
  it("un pellizco decidido entra en un cuadro", () => {
    const p = new PinchState();
    // La mano viene cerrándose y en el cuadro siguiente toca.
    expect([0.9, 0.4, 0.12].map((r) => p.update(r))).toEqual([false, false, true]);
  });

  it("sigue sin activarse por un único cuadro ruidoso", () => {
    const p = new PinchState();
    expect([0.9, 0.9, 0.05, 0.9, 0.9].map((r) => p.update(r)).some(Boolean)).toBe(false);
  });
});

describe("toque de cuerda", () => {
  const s: LiveString = {
    id: "a", a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, midi: 40, freq: 82.41, note: "E2",
    width: 3, wound: true, length: 100,
  };
  const at = (x: number, y: number): Pointer => ({ id: "h", kind: "hand", tip: { x, y }, pinch: { x, y }, pinching: false });

  it("un cruce en diagonal cerca del extremo suena aunque el punto medio caiga afuera", () => {
    const c = new InteractionController();
    const ev: InteractionEvent[] = [
      ...c.step("hand", [at(80, -10)], [s], 1000),
      ...c.step("hand", [at(290, 200)], [s], 1033),
    ];
    const plucks = ev.filter((e) => e.type === "pluck") as Extract<InteractionEvent, { type: "pluck" }>[];
    expect(plucks).toHaveLength(1);
    expect(plucks[0].t).toBeCloseTo(0.9, 2);
  });

  it("un cruce que pasa por fuera del extremo no suena", () => {
    const c = new InteractionController();
    const ev = [...c.step("hand", [at(110, -10)], [s], 1000), ...c.step("hand", [at(130, 20)], [s], 1033)];
    expect(ev.filter((e) => e.type === "pluck")).toHaveLength(0);
  });
});
