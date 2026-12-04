import { describe, expect, it } from "vitest";
import { InteractionController, type InteractionEvent, type Pointer } from "../src/strings/interaction";
import { HandTracker, type RawHand, type Vec3 } from "../src/vision/hands";
import { mulberry32 } from "../src/audio/dsp";

/** Mano sintética; `ratio` = distancia pulgar–índice / tamaño de palma. */
function hand(cx: number, cy: number, ratio: number): RawHand {
  const pts: Vec3[] = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  pts[0] = { x: cx, y: cy + 0.1, z: 0 };
  pts[9] = { x: cx, y: cy, z: 0 };
  pts[8] = { x: cx + 0.02, y: cy - 0.08, z: 0 };
  pts[4] = { x: cx + 0.02 + ratio * 0.1, y: cy - 0.08, z: 0 };
  return { landmarks: pts };
}

const toScreen = (x: number, y: number) => ({ x: x * 1280, y: y * 720 });

interface Sim {
  /** Por cuadro: lista de manos (centro x, y, ratio) o null si el detector la perdió. */
  frames: ({ x: number; y: number; r: number } | null)[][];
}

function play(sim: Sim, fps = 30): { events: InteractionEvent[]; c: InteractionController } {
  const tracker = new HandTracker();
  const c = new InteractionController();
  const events: InteractionEvent[] = [];
  sim.frames.forEach((f, i) => {
    const now = 1000 + (i * 1000) / fps;
    const raw = f.filter((h): h is { x: number; y: number; r: number } => !!h).map((h) => hand(h.x, h.y, h.r));
    const hands = tracker.update(raw, now, toScreen);
    const pointers: Pointer[] = hands.map((h) => ({
      id: `hand-${h.id}`, kind: "hand", tip: h.tip, pinch: h.pinchPoint, pinching: h.pinching, stale: h.stale,
    }));
    events.push(...c.step("hand", pointers, [], now));
  });
  return { events, c };
}

/** Gesto natural: las dos manos pellizcan juntas al centro y se separan. */
function stretch(opts: { noise: number; glitch?: number[]; seed?: number }): Sim {
  const rng = mulberry32(opts.seed ?? 1);
  const frames: Sim["frames"] = [];
  const open = 0.9;
  const N = 75;
  for (let i = 0; i < N; i++) {
    const pinched = i >= 5 && i < 50;
    const k = Math.min(1, Math.max(0, (i - 10) / 30)); // separación progresiva
    const lx = 0.45 - 0.3 * k;
    const rx = 0.55 + 0.3 * k;
    const r = () => (pinched ? 0.22 + (rng() * 2 - 1) * opts.noise : open);
    const left = { x: lx, y: 0.5, r: r() };
    let right: { x: number; y: number; r: number } | null = { x: rx, y: 0.5, r: r() };
    // Cuadros con la mano derecha mal estimada (desenfoque al moverse rápido).
    if (opts.glitch?.includes(i)) right = { ...right, r: 0.6 };
    frames.push([left, right]);
  }
  return { frames };
}

const commits = (ev: InteractionEvent[]) => ev.filter((e) => e.type === "commit");

describe("gesto de dos manos de punta a punta", () => {
  it("caso limpio: crea una cuerda larga", () => {
    const { events } = play(stretch({ noise: 0.03 }));
    expect(commits(events)).toHaveLength(1);
  });

  it("ruido realista del pellizco: igual crea la cuerda", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { events } = play(stretch({ noise: 0.12, seed }));
      expect(commits(events), `semilla ${seed}`).toHaveLength(1);
    }
  });

  it("un tropiezo breve de una mano al empezar a separarlas no arruina el gesto", () => {
    const { events } = play(stretch({ noise: 0.03, glitch: [12, 13, 14, 15] }));
    const c = commits(events) as Extract<InteractionEvent, { type: "commit" }>[];
    expect(c).toHaveLength(1);
    expect(c[0].b.x - c[0].a.x).toBeGreaterThan(600);
  });

  it("la mano derecha se pierde unos cuadros: el trazo sigue", () => {
    const sim = stretch({ noise: 0.03 });
    for (const i of [20, 21, 22, 23]) sim.frames[i] = [sim.frames[i][0]];
    const c = commits(play(sim).events) as Extract<InteractionEvent, { type: "commit" }>[];
    expect(c).toHaveLength(1);
    expect(c[0].b.x - c[0].a.x).toBeGreaterThan(600);
  });
});
