import { describe, expect, it } from "vitest";
import { InteractionController, snapDraft, type InteractionEvent, type Pointer } from "../src/strings/interaction";
import type { LiveString } from "../src/strings/model";
import { crossing, signedDistance } from "../src/strings/geometry";

const str = (id: string, ax: number, ay: number, bx: number, by: number): LiveString => ({
  id, a: { x: ax, y: ay }, b: { x: bx, y: by }, midi: 40, freq: 82.41, note: "E2",
  width: 3, wound: true, length: Math.hypot(bx - ax, by - ay),
});

const finger = (x: number, y: number, pinching = false, extra: Partial<Pointer> = {}): Pointer => ({
  id: "h1", kind: "hand", tip: { x, y }, pinch: { x, y }, pinching, ...extra,
});

function run(c: InteractionController, strings: LiveString[], frames: Pointer[][], dt = 16): InteractionEvent[] {
  const out: InteractionEvent[] = [];
  frames.forEach((f, i) => out.push(...c.step("hand", f, strings, 1000 + i * dt)));
  return out;
}

describe("rasgueo", () => {
  const s = str("a", 100, 300, 700, 300);

  it("cruzar la cuerda la toca una vez, en el punto correcto", () => {
    const c = new InteractionController();
    const ev = run(c, [s], [[finger(400, 250)], [finger(400, 280)], [finger(400, 320)], [finger(400, 350)]]);
    const plucks = ev.filter((e) => e.type === "pluck");
    expect(plucks).toHaveLength(1);
    const p = plucks[0] as Extract<InteractionEvent, { type: "pluck" }>;
    expect(p.t).toBeCloseTo(0.5, 1);
  });

  it("un cruce muy rápido entre dos cuadros también suena", () => {
    const c = new InteractionController();
    const ev = run(c, [s], [[finger(300, 150)], [finger(320, 460)]]);
    expect(ev.filter((e) => e.type === "pluck")).toHaveLength(1);
  });

  it("el temblor sobre la cuerda no dispara notas", () => {
    const c = new InteractionController();
    const frames = Array.from({ length: 40 }, (_, i) => [finger(400, 300 + (i % 2 ? 3 : -3))]);
    const ev = run(c, [s], [[finger(400, 290)], ...frames]);
    expect(ev.filter((e) => e.type === "pluck")).toHaveLength(0);
  });

  it("pasar por fuera del extremo no la toca", () => {
    const c = new InteractionController();
    const ev = run(c, [s], [[finger(760, 250)], [finger(760, 350)]]);
    expect(ev.filter((e) => e.type === "pluck")).toHaveLength(0);
  });

  it("ida y vuelta: dos notas", () => {
    const c = new InteractionController();
    const ev = run(c, [s], [[finger(400, 250)], [finger(400, 350)], [finger(400, 340)], [finger(400, 250)]], 50);
    expect(ev.filter((e) => e.type === "pluck")).toHaveLength(2);
  });

  it("más velocidad, más intensidad", () => {
    const amp = (dy: number) => {
      const c = new InteractionController();
      const ev = run(c, [s], [[finger(400, 300 - dy)], [finger(400, 300 - dy / 3)], [finger(400, 300 + dy / 3)]]);
      return (ev.find((e) => e.type === "pluck") as { amp: number }).amp;
    };
    expect(amp(120)).toBeGreaterThan(amp(20));
  });

  it("rasguea varias cuerdas en un solo pase", () => {
    const set = [str("a", 100, 200, 700, 200), str("b", 100, 240, 700, 240), str("c", 100, 280, 700, 280)];
    const c = new InteractionController();
    const ev = run(c, set, [[finger(400, 150)], [finger(400, 220)], [finger(400, 260)], [finger(400, 320)]]);
    expect(ev.filter((e) => e.type === "pluck").map((e) => (e as { stringId: string }).stringId)).toEqual(["a", "b", "c"]);
  });

  it("pellizcando no toca y al soltar no suena de golpe", () => {
    const c = new InteractionController();
    const ev = run(c, [s], [[finger(400, 250, true)], [finger(400, 350, true)], [finger(400, 352)], [finger(400, 355)]]);
    expect(ev.filter((e) => e.type === "pluck")).toHaveLength(0);
  });

  it("una mano perdida un instante no toca", () => {
    const c = new InteractionController();
    const ev = run(c, [s], [[finger(400, 250)], [finger(400, 350, false, { stale: true })]]);
    expect(ev.filter((e) => e.type === "pluck")).toHaveLength(0);
  });
});

const hand = (id: string, x: number, y: number, pinching = false): Pointer => ({
  id, kind: "hand", tip: { x, y }, pinch: { x, y }, pinching,
});

/** Repite un cuadro el tiempo suficiente para superar el margen de soltado (16 ms por cuadro). */
const hold = (frame: Pointer[], n = 20): Pointer[][] => Array.from({ length: n }, () => frame);

const commits = (ev: InteractionEvent[]) => ev.filter((e) => e.type === "commit");

describe("tender cuerdas", () => {
  it("con una sola mano, pellizcar y arrastrar no crea nada", () => {
    const c = new InteractionController();
    const ev = run(c, [], [[finger(100, 100)], [finger(100, 100, true)], [finger(300, 103, true)], [finger(400, 104, true)], [finger(400, 104)]]);
    expect(ev.find((e) => e.type === "commit")).toBeUndefined();
    expect(c.drafts).toHaveLength(0);
  });

  it("dos manos pellizcando tienden la cuerda entre ambas; al soltar queda fija", () => {
    const c = new InteractionController();
    const ev = run(c, [], [
      [hand("L", 150, 300), hand("R", 600, 310)],
      [hand("L", 150, 300, true), hand("R", 600, 310)],
      [hand("L", 150, 300, true), hand("R", 600, 310, true)],
      [hand("L", 140, 300, true), hand("R", 650, 302, true)],
      ...hold([hand("L", 140, 300, true), hand("R", 650, 302)]),
    ]);
    const commits = ev.filter((e) => e.type === "commit") as Extract<InteractionEvent, { type: "commit" }>[];
    expect(commits).toHaveLength(1);
    expect(commits[0].a).toEqual({ x: 140, y: 300 });
    expect(commits[0].b).toEqual({ x: 650, y: 300 }); // casi horizontal → recta
    expect(c.drafts).toHaveLength(0);
  });

  it("mientras ambas pellizcan se ve la vista previa", () => {
    const c = new InteractionController();
    run(c, [], [
      [hand("L", 150, 300, true), hand("R", 600, 400, true)],
      [hand("L", 150, 300, true), hand("R", 600, 400, true)],
    ]);
    expect(c.drafts).toHaveLength(1);
  });

  it("un soltado brevísimo de una mano no corta la cuerda", () => {
    const c = new InteractionController();
    const ev = run(c, [], [
      [hand("L", 150, 300, true), hand("R", 400, 300, true)],
      [hand("L", 150, 300, true), hand("R", 450, 300)],
      [hand("L", 150, 300, true), hand("R", 500, 300)],
      [hand("L", 150, 300, true), hand("R", 600, 300, true)],
      [hand("L", 150, 300, true), hand("R", 700, 300, true)],
    ]);
    expect(commits(ev)).toHaveLength(0);
    expect(c.drafts[0].b.x).toBe(700);
  });

  it("la mano que sigue pellizcando puede tender la siguiente cuerda", () => {
    const c = new InteractionController();
    const ev = run(c, [], [
      [hand("L", 150, 300, true), hand("R", 600, 300, true)],
      ...hold([hand("L", 150, 300, true), hand("R", 600, 300)]),
      [hand("L", 150, 300, true), hand("R", 600, 400, true)],
      ...hold([hand("L", 150, 300, true), hand("R", 600, 400)]),
    ]);
    expect(commits(ev)).toHaveLength(2);
  });

  it("perder una mano del todo fija la cuerda", () => {
    const c = new InteractionController();
    const ev = run(c, [], [
      [hand("L", 150, 300, true), hand("R", 600, 300, true)],
      ...hold([hand("L", 150, 300, true)]),
    ]);
    expect(ev.filter((e) => e.type === "commit")).toHaveLength(1);
  });

  it("dos manos demasiado juntas no crean nada", () => {
    const c = new InteractionController();
    const ev = run(c, [], [
      [hand("L", 300, 300, true), hand("R", 340, 300, true)],
      [hand("L", 300, 300), hand("R", 340, 300)],
    ]);
    expect(ev.find((e) => e.type === "commit")).toBeUndefined();
  });

  it("con el mouse, arrastrar sigue tendiendo una cuerda", () => {
    const c = new InteractionController();
    const m = (x: number, y: number, pinching: boolean): Pointer => ({ id: "mouse", kind: "mouse", tip: { x, y }, pinch: { x, y }, pinching });
    const ev = [
      ...c.step("mouse", [m(100, 100, true)], [], 0),
      ...c.step("mouse", [m(400, 100, true)], [], 16),
      ...c.step("mouse", [m(400, 100, false)], [], 32),
    ];
    expect(ev.filter((e) => e.type === "commit")).toHaveLength(1);
  });

  it("pellizcar sobre un botón opera la interfaz en vez de dibujar", () => {
    const c = new InteractionController((p) => p.y > 500);
    const ev = run(c, [], [[finger(100, 600, true)], [finger(400, 600, true)], [finger(400, 600)]]);
    expect(ev.map((e) => e.type)).toEqual(["ui-down", "ui-move", "ui-move", "ui-up"]);
    expect(ev.find((e) => e.type === "commit")).toBeUndefined();
  });

  it("alinea los extremos con cuerdas existentes", () => {
    const existing = [str("a", 100, 200, 700, 200)];
    const d = snapDraft("h", { x: 104, y: 260 }, { x: 695, y: 262 }, existing);
    expect(d.b.x).toBe(700);
    expect(d.b.y).toBe(260);
  });
});

describe("geometría", () => {
  it("distancia con signo", () => {
    expect(signedDistance({ x: 0, y: 10 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(10);
    expect(signedDistance({ x: 0, y: -10 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(-10);
  });
  it("intersección de segmentos", () => {
    expect(crossing({ x: 5, y: -5 }, { x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(0.5);
    expect(crossing({ x: 15, y: -5 }, { x: 15, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeNull();
  });
});
