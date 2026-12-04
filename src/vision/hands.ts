import { OneEuro2 } from "./one-euro";

export interface Vec2 {
  x: number;
  y: number;
}
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Una mano tal como la entrega el detector, en coordenadas normalizadas de la imagen. */
export interface RawHand {
  landmarks: Vec3[];
  world?: Vec3[];
  handedness?: string;
}

export interface TrackedHand {
  id: number;
  handedness: string;
  /** 21 puntos suavizados, en píxeles de pantalla. */
  points: Vec2[];
  /** Punta del índice, filtro liviano (baja latencia) para tocar. */
  tip: Vec2;
  /** Punto medio índice–pulgar, filtro fuerte para dibujar líneas limpias. */
  pinchPoint: Vec2;
  pinching: boolean;
  /** 0 = abierta, 1 = pellizco cerrado. Sirve para la retroalimentación visual. */
  pinchAmount: number;
  /** Relación pulgar–índice / palma suavizada (diagnóstico). */
  pinchRatio: number;
  /** true mientras la mano se perdió hace poco y se mantiene por gracia. */
  stale: boolean;
}

export const LM = {
  WRIST: 0,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_TIP: 12,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_TIP: 20,
} as const;

export const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

export const PINCH_ENTER = 0.35;
export const PINCH_EXIT = 0.5;
const ENTER_FRAMES = 2;
const EXIT_FRAMES = 3;
const GRACE_MS = 220;
const MATCH_RADIUS = 0.22;

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Relación pellizco / tamaño de palma: invariante a la distancia de la cámara y a la rotación. */
export function pinchRatio(hand: RawHand): number {
  const p = hand.world && hand.world.length === 21 ? hand.world : hand.landmarks;
  const palm = dist3(p[LM.WRIST], p[LM.MIDDLE_MCP]);
  if (palm < 1e-6) return 1;
  return dist3(p[LM.THUMB_TIP], p[LM.INDEX_TIP]) / palm;
}

/** Histéresis con confirmación por cuadros: no parpadea en el umbral. */
export class PinchState {
  pinching = false;
  ratio = 1;
  private streak = 0;

  update(raw: number): boolean {
    this.ratio = this.ratio === 1 ? raw : this.ratio * 0.25 + raw * 0.75;
    const r = this.ratio;
    if (!this.pinching) {
      this.streak = r < PINCH_ENTER ? this.streak + 1 : 0;
      if (this.streak >= ENTER_FRAMES) {
        this.pinching = true;
        this.streak = 0;
      }
    } else {
      this.streak = r > PINCH_EXIT ? this.streak + 1 : 0;
      if (this.streak >= EXIT_FRAMES) {
        this.pinching = false;
        this.streak = 0;
      }
    }
    return this.pinching;
  }

  get amount(): number {
    return Math.min(1, Math.max(0, (0.75 - this.ratio) / (0.75 - PINCH_ENTER)));
  }
}

interface Slot {
  id: number;
  handedness: string;
  center: Vec2;
  lastSeen: number;
  pointFilters: OneEuro2[];
  tipFilter: OneEuro2;
  pinchFilter: OneEuro2;
  pinch: PinchState;
  state: TrackedHand | null;
}

type ToScreen = (x: number, y: number) => Vec2;

/**
 * Mantiene la identidad de cada mano entre cuadros (el detector no garantiza
 * el orden), suaviza cada punto y tolera pérdidas breves de detección.
 */
export class HandTracker {
  private slots: Slot[] = [];
  private nextId = 1;

  update(raw: RawHand[], nowMs: number, toScreen: ToScreen): TrackedHand[] {
    const t = nowMs / 1000;
    const centers = raw.map((h) => center(h));

    // Asignación codiciosa por cercanía (con dos manos es óptima).
    const pairs: { s: number; r: number; d: number }[] = [];
    this.slots.forEach((slot, s) =>
      centers.forEach((c, r) => {
        const d = Math.hypot(slot.center.x - c.x, slot.center.y - c.y);
        if (d < MATCH_RADIUS) pairs.push({ s, r, d });
      }),
    );
    pairs.sort((a, b) => a.d - b.d);
    const usedS = new Set<number>();
    const usedR = new Set<number>();
    const assign = new Map<number, Slot>();
    for (const p of pairs) {
      if (usedS.has(p.s) || usedR.has(p.r)) continue;
      usedS.add(p.s);
      usedR.add(p.r);
      assign.set(p.r, this.slots[p.s]);
    }
    raw.forEach((_, r) => {
      if (!assign.has(r)) {
        const slot = this.newSlot();
        this.slots.push(slot);
        assign.set(r, slot);
      }
    });

    for (const [r, slot] of assign) {
      const hand = raw[r];
      slot.lastSeen = nowMs;
      slot.center = centers[r];
      slot.handedness = hand.handedness ?? slot.handedness;
      const points = hand.landmarks.map((p, i) => {
        const s = toScreen(p.x, p.y);
        return slot.pointFilters[i].filter(s.x, s.y, t);
      });
      const tipRaw = toScreen(hand.landmarks[LM.INDEX_TIP].x, hand.landmarks[LM.INDEX_TIP].y);
      const th = hand.landmarks[LM.THUMB_TIP];
      const ix = hand.landmarks[LM.INDEX_TIP];
      const pinchRaw = toScreen((th.x + ix.x) / 2, (th.y + ix.y) / 2);
      const pinching = slot.pinch.update(pinchRatio(hand));
      slot.state = {
        id: slot.id,
        handedness: slot.handedness,
        points,
        tip: slot.tipFilter.filter(tipRaw.x, tipRaw.y, t),
        pinchPoint: slot.pinchFilter.filter(pinchRaw.x, pinchRaw.y, t),
        pinching,
        pinchAmount: slot.pinch.amount,
        pinchRatio: slot.pinch.ratio,
        stale: false,
      };
    }

    this.slots = this.slots.filter((s) => nowMs - s.lastSeen <= GRACE_MS);
    const out: TrackedHand[] = [];
    for (const s of this.slots) {
      if (!s.state) continue;
      if (s.lastSeen !== nowMs) s.state = { ...s.state, stale: true };
      out.push(s.state);
    }
    return out;
  }

  private newSlot(): Slot {
    return {
      id: this.nextId++,
      handedness: "",
      center: { x: 0, y: 0 },
      lastSeen: 0,
      pointFilters: Array.from({ length: 21 }, () => new OneEuro2(1.2, 8)),
      tipFilter: new OneEuro2(3, 25),
      pinchFilter: new OneEuro2(0.9, 6),
      pinch: new PinchState(),
      state: null,
    };
  }
}

function center(h: RawHand): Vec2 {
  const a = h.landmarks[LM.WRIST];
  const b = h.landmarks[LM.MIDDLE_MCP];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
