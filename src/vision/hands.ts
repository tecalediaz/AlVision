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
/** Por debajo de esto el pellizco es inequívoco y entra sin esperar un segundo cuadro. */
const PINCH_FAST = 0.25;
/** Los dedos empiezan a separarse: el punto de pellizco se congela hasta confirmar. */
const PINCH_LOOSEN = PINCH_ENTER + 0.04;
const LOOSEN_RISE = 0.12;
const ENTER_FRAMES = 2;
const EXIT_FRAMES = 3;
const GRACE_MS = 220;
const MATCH_RADIUS = 0.22;
/** Costo extra (en unidades de imagen) por emparejar manos con lateralidad distinta. */
const HANDEDNESS_PENALTY = 0.08;

/*
 * Filtros One Euro con la velocidad medida en palmas por segundo. Ajustados con
 * temblor sintético de 2 px a 30 cuadros/s (ver tests/hands.test.ts): la punta
 * prioriza poco retardo para tocar; el pellizco prioriza quietud para fijar extremos.
 */
const TIP_FILTER = [0.5, 8, 4] as const;
const PINCH_FILTER = [0.5, 2, 8] as const;
const POINT_FILTER = [1, 4, 8] as const;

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
  private started = false;
  private streak = 0;
  /** Relación mínima alcanzada durante el pellizco actual. */
  private minRatio = 1;

  update(raw: number): boolean {
    this.ratio = this.started ? this.ratio * 0.25 + raw * 0.75 : raw;
    this.started = true;
    const r = this.ratio;
    if (!this.pinching) {
      this.streak = r < PINCH_ENTER ? this.streak + 1 : 0;
      if (this.streak >= ENTER_FRAMES || r < PINCH_FAST) {
        this.pinching = true;
        this.streak = 0;
        this.minRatio = r;
      }
    } else {
      this.minRatio = Math.min(this.minRatio, r);
      this.streak = r > PINCH_EXIT ? this.streak + 1 : 0;
      if (this.streak >= EXIT_FRAMES) {
        this.pinching = false;
        this.streak = 0;
      }
    }
    return this.pinching;
  }

  /** Pellizco todavía activo pero los dedos se están abriendo (probable suelta). */
  get loosening(): boolean {
    return this.pinching && (this.ratio > PINCH_LOOSEN || this.ratio > this.minRatio + LOOSEN_RISE);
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
  /** Tamaño de la mano en píxeles de pantalla, suavizado (escala de los filtros). */
  scale: number;
  /** Punto de pellizco fijado mientras los dedos se abren, para que el extremo no salte al soltar. */
  heldPinch: Vec2 | null;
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
        if (d >= MATCH_RADIUS) return;
        const hd = raw[r].handedness;
        const mismatch = !!hd && !!slot.handedness && hd !== slot.handedness;
        pairs.push({ s, r, d: d + (mismatch ? HANDEDNESS_PENALTY : 0) });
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
      const screen = hand.landmarks.map((p) => toScreen(p.x, p.y));
      const size = handSize(screen);
      slot.scale = slot.scale > 0 ? slot.scale * 0.8 + size * 0.2 : size;
      const k = slot.scale;
      const points = screen.map((p, i) => slot.pointFilters[i].filter(p.x, p.y, t, k));
      const tipRaw = screen[LM.INDEX_TIP];
      const th = screen[LM.THUMB_TIP];
      const pinchRaw = { x: (th.x + tipRaw.x) / 2, y: (th.y + tipRaw.y) / 2 };
      const pinching = slot.pinch.update(pinchRatio(hand));
      const pinchSmooth = slot.pinchFilter.filter(pinchRaw.x, pinchRaw.y, t, k);
      // Mientras el pellizco se afloja, el extremo queda donde estaba firme.
      if (!pinching) slot.heldPinch = null;
      else if (!slot.pinch.loosening || !slot.heldPinch) slot.heldPinch = pinchSmooth;
      slot.state = {
        id: slot.id,
        handedness: slot.handedness,
        points,
        tip: slot.tipFilter.filter(tipRaw.x, tipRaw.y, t, k),
        pinchPoint: slot.heldPinch ?? pinchSmooth,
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
      pointFilters: Array.from({ length: 21 }, () => new OneEuro2(...POINT_FILTER)),
      tipFilter: new OneEuro2(...TIP_FILTER),
      pinchFilter: new OneEuro2(...PINCH_FILTER),
      pinch: new PinchState(),
      scale: 0,
      heldPinch: null,
      state: null,
    };
  }
}

/**
 * Tamaño de la mano en pantalla: el mayor entre el largo de la palma y su ancho
 * corregido, para que no se achique cuando la mano se inclina respecto de la cámara.
 */
export function handSize(p: Vec2[]): number {
  const length = Math.hypot(p[LM.WRIST].x - p[LM.MIDDLE_MCP].x, p[LM.WRIST].y - p[LM.MIDDLE_MCP].y);
  const width = Math.hypot(p[LM.INDEX_MCP].x - p[LM.PINKY_MCP].x, p[LM.INDEX_MCP].y - p[LM.PINKY_MCP].y);
  return Math.max(40, length, width * 1.25);
}

function center(h: RawHand): Vec2 {
  const a = h.landmarks[LM.WRIST];
  const b = h.landmarks[LM.MIDDLE_MCP];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
