import type { Vec2 } from "../vision/hands";
import { dist, project, signedDistance } from "./geometry";
import type { LiveString } from "./model";

/** Un dedo/puntero capaz de tocar y de dibujar. Las manos y el mouse usan la misma vía. */
export interface Pointer {
  id: string;
  kind: "hand" | "mouse";
  /** Punto que toca las cuerdas (punta del índice). */
  tip: Vec2;
  /** Punto que dibuja (centro del pellizco). */
  pinch: Vec2;
  pinching: boolean;
  /** La mano se perdió hace un instante: no toca, pero no corta el trazo. */
  stale?: boolean;
}

export interface Draft {
  pointerId: string;
  a: Vec2;
  b: Vec2;
  guides: { from: Vec2; to: Vec2 }[];
  axisLocked: boolean;
}

export type InteractionEvent =
  | { type: "pluck"; stringId: string; pointerId: string; t: number; amp: number; at: Vec2 }
  | { type: "commit"; a: Vec2; b: Vec2 }
  | { type: "ui-down"; pointerId: string; at: Vec2 }
  | { type: "ui-move"; pointerId: string; at: Vec2 }
  | { type: "ui-up"; pointerId: string; at: Vec2 };

export const MIN_STRING_LENGTH = 80;
const DEAD_ZONE = 5; // px a cada lado de la cuerda sin cambio de lado (anti-temblor)
const COOLDOWN_MS = 70;
const ALIGN_PX = 14;
const ANGLE_SNAP_DEG = 6;
const FULL_SPEED = 1600; // px/s perpendicular para un ataque al máximo

interface PointerState {
  kind: Pointer["kind"];
  lastTip: Vec2 | null;
  lastTime: number;
  vel: Vec2;
  sides: Map<string, number>;
  lastPluck: Map<string, number>;
  wasPinching: boolean;
  mode: "none" | "draw" | "hold" | "ui";
  anchor: Vec2 | null;
  draft: Draft | null;
}

interface PairState {
  ids: [string, string];
  /** Último punto de pellizco válido de cada mano. */
  ends: [Vec2, Vec2];
  /** Desde cuándo falta alguna de las dos (null = ambas pellizcan). */
  releasedAt: number | null;
  draft: Draft;
}

/**
 * Tiempo que una mano puede dejar de pellizcar (o perderse) sin soltar la cuerda.
 * MediaPipe a veces lee mal un pellizco durante unos cuadros cuando la mano se mueve rápido.
 */
export const PAIR_RELEASE_MS = 250;

export class InteractionController {
  private states = new Map<string, PointerState>();
  /** Cuerda en curso entre dos manos que pellizcan a la vez. */
  private pair: PairState | null = null;

  constructor(private hitUI: (p: Vec2) => boolean = () => false) {}

  get drafts(): Draft[] {
    const out: Draft[] = [];
    for (const s of this.states.values()) if (s.draft) out.push(s.draft);
    if (this.pair) out.push(this.pair.draft);
    return out;
  }

  /** Procesa un cuadro de una fuente. Los punteros ausentes de esa fuente se dan por terminados. */
  step(kind: Pointer["kind"], pointers: Pointer[], strings: LiveString[], nowMs: number): InteractionEvent[] {
    const events: InteractionEvent[] = [];
    const seen = new Set<string>();
    for (const p of pointers) {
      seen.add(p.id);
      let st = this.states.get(p.id);
      if (!st) {
        st = {
          kind: p.kind,
          lastTip: null,
          lastTime: nowMs,
          vel: { x: 0, y: 0 },
          sides: new Map(),
          lastPluck: new Map(),
          wasPinching: false,
          mode: "none",
          anchor: null,
          draft: null,
        };
        this.states.set(p.id, st);
      }
      this.updateDrawing(p, st, strings, events);
      this.updatePlucking(p, st, strings, nowMs, events);
      st.wasPinching = p.pinching;
      st.lastTip = p.tip;
      st.lastTime = nowMs;
    }
    if (kind === "hand") this.updatePair(pointers, strings, nowMs, events);
    for (const [id, st] of this.states) {
      if (st.kind === kind && !seen.has(id)) {
        if (st.mode === "ui" && st.lastTip) events.push({ type: "ui-up", pointerId: id, at: st.lastTip });
        this.states.delete(id);
      }
    }
    return events;
  }

  /** Olvida el lado registrado de una cuerda (al crearla o borrarla). */
  forget(stringId: string): void {
    for (const st of this.states.values()) {
      st.sides.delete(stringId);
      st.lastPluck.delete(stringId);
    }
  }

  private updateDrawing(p: Pointer, st: PointerState, strings: LiveString[], events: InteractionEvent[]): void {
    const started = p.pinching && !st.wasPinching;
    const ended = !p.pinching && st.wasPinching;

    if (started) {
      if (p.kind === "hand" && this.hitUI(p.pinch)) {
        st.mode = "ui";
        events.push({ type: "ui-down", pointerId: p.id, at: p.pinch });
      } else if (p.kind === "hand") {
        st.mode = "hold";
      } else {
        st.mode = "draw";
        st.anchor = alignPoint(p.pinch, strings, []).point;
      }
    }

    if (p.pinching && st.mode === "ui") {
      events.push({ type: "ui-move", pointerId: p.id, at: p.pinch });
    }

    if (p.pinching && st.mode === "draw" && st.anchor) {
      st.draft = snapDraft(p.id, st.anchor, p.pinch, strings);
    }

    if (ended) {
      if (st.mode === "ui") events.push({ type: "ui-up", pointerId: p.id, at: p.pinch });
      if (st.mode === "draw" && st.draft && dist(st.draft.a, st.draft.b) >= MIN_STRING_LENGTH) {
        events.push({ type: "commit", a: st.draft.a, b: st.draft.b });
      }
      st.mode = "none";
      st.anchor = null;
      st.draft = null;
    }
  }

  /**
   * Con las manos, una cuerda se tiende entre dos pellizcos simultáneos:
   * cada mano sostiene un extremo. Al soltar cualquiera de las dos, queda fija.
   */
  private updatePair(pointers: Pointer[], strings: LiveString[], nowMs: number, events: InteractionEvent[]): void {
    const pinchingOk = (p: Pointer) => p.pinching && this.states.get(p.id)?.mode !== "ui";
    const holding = pointers.filter((p) => p.pinching && this.states.get(p.id)?.mode === "hold");

    if (!this.pair) {
      if (holding.length >= 2) {
        const [a, b] = holding.slice(0, 2).sort((x, y) => x.pinch.x - y.pinch.x);
        this.pair = {
          ids: [a.id, b.id],
          ends: [a.pinch, b.pinch],
          releasedAt: null,
          draft: pairDraft(a.id, b.id, a.pinch, b.pinch, strings),
        };
      }
      return;
    }

    const pair = this.pair;
    const found = pair.ids.map((id) => pointers.find((p) => p.id === id && pinchingOk(p)));
    found.forEach((p, i) => {
      if (p) pair.ends[i] = p.pinch;
    });

    // Si exactamente una mano falta y aparece otra pellizcando (el detector le dio
    // una identidad nueva), se la adopta como el mismo extremo.
    const missing = found.findIndex((p) => !p);
    if (missing !== -1 && found.filter(Boolean).length === 1) {
      const other = pair.ids[1 - missing];
      const candidate = holding.find((p) => p.id !== other && !pair.ids.includes(p.id));
      if (candidate) {
        pair.ids[missing] = candidate.id;
        pair.ends[missing] = candidate.pinch;
        found[missing] = candidate;
      }
    }

    if (found[0] && found[1]) {
      pair.releasedAt = null;
    } else {
      pair.releasedAt ??= nowMs;
      if (nowMs - pair.releasedAt >= PAIR_RELEASE_MS) {
        const d = pair.draft;
        if (dist(d.a, d.b) >= MIN_STRING_LENGTH) events.push({ type: "commit", a: d.a, b: d.b });
        this.pair = null;
        return;
      }
    }
    pair.draft = pairDraft(pair.ids[0], pair.ids[1], pair.ends[0], pair.ends[1], strings);
  }

  /** Estado legible para el panel de diagnóstico. */
  debugPair(): string {
    if (!this.pair) return "sin par";
    const d = this.pair.draft;
    return `par ${this.pair.ids.join(" + ")} · ${Math.round(dist(d.a, d.b))}px${this.pair.releasedAt !== null ? " · soltando" : ""}`;
  }

  debugMode(pointerId: string): string {
    return this.states.get(pointerId)?.mode ?? "-";
  }

  private updatePlucking(
    p: Pointer,
    st: PointerState,
    strings: LiveString[],
    nowMs: number,
    events: InteractionEvent[],
  ): void {
    // Velocidad suavizada de la punta
    if (st.lastTip) {
      const dt = Math.max(4, nowMs - st.lastTime) / 1000;
      const vx = (p.tip.x - st.lastTip.x) / dt;
      const vy = (p.tip.y - st.lastTip.y) / dt;
      st.vel = { x: st.vel.x * 0.35 + vx * 0.65, y: st.vel.y * 0.35 + vy * 0.65 };
    }

    // Pellizcando o con la mano perdida: no toca. Al volver, el lado se reinicia sin sonar.
    if (p.pinching || p.stale) {
      st.sides.clear();
      return;
    }

    for (const s of strings) {
      const d = signedDistance(p.tip, s.a, s.b);
      const side = d > DEAD_ZONE ? 1 : d < -DEAD_ZONE ? -1 : 0;
      const prev = st.sides.get(s.id);
      if (side === 0) continue;
      if (prev === undefined) {
        st.sides.set(s.id, side);
        continue;
      }
      if (side === prev) continue;
      st.sides.set(s.id, side);

      // Cruzó la recta: ¿fue dentro del tramo de la cuerda? Se usa el punto exacto
      // donde el trayecto entre cuadros corta la recta, no el punto medio.
      const from = st.lastTip ?? p.tip;
      const u = project(lineCrossing(from, p.tip, s.a, s.b), s.a, s.b);
      if (u < -0.02 || u > 1.02) continue;
      const last = st.lastPluck.get(s.id) ?? -Infinity;
      if (nowMs - last < COOLDOWN_MS) continue;
      st.lastPluck.set(s.id, nowMs);

      const dx = s.b.x - s.a.x;
      const dy = s.b.y - s.a.y;
      const len = Math.hypot(dx, dy) || 1;
      const vPerp = Math.abs((st.vel.x * -dy + st.vel.y * dx) / len);
      const amp = Math.min(1, Math.max(0.12, Math.pow(vPerp / FULL_SPEED, 0.7)));
      const t = Math.min(1, Math.max(0, u));
      events.push({
        type: "pluck",
        stringId: s.id,
        pointerId: p.id,
        t,
        amp,
        at: { x: s.a.x + dx * t, y: s.a.y + dy * t },
      });
    }
  }
}

/** Punto donde el trayecto from→to corta la recta de la cuerda (o `to` si no la corta). */
export function lineCrossing(from: Vec2, to: Vec2, a: Vec2, b: Vec2): Vec2 {
  const d0 = signedDistance(from, a, b);
  const d1 = signedDistance(to, a, b);
  if (d0 === d1 || Math.sign(d0) === Math.sign(d1)) return to;
  const k = d0 / (d0 - d1);
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
}

/** Alinea un punto con los extremos de las cuerdas existentes (eje por eje). */
export function alignPoint(
  p: Vec2,
  strings: LiveString[],
  lockedAxes: ("x" | "y")[],
): { point: Vec2; guides: { from: Vec2; to: Vec2 }[] } {
  const out = { ...p };
  const guides: { from: Vec2; to: Vec2 }[] = [];
  let bestX = ALIGN_PX;
  let bestY = ALIGN_PX;
  let gx: Vec2 | null = null;
  let gy: Vec2 | null = null;
  for (const s of strings) {
    for (const e of [s.a, s.b]) {
      if (!lockedAxes.includes("x") && Math.abs(e.x - p.x) < bestX) {
        bestX = Math.abs(e.x - p.x);
        out.x = e.x;
        gx = e;
      }
      if (!lockedAxes.includes("y") && Math.abs(e.y - p.y) < bestY) {
        bestY = Math.abs(e.y - p.y);
        out.y = e.y;
        gy = e;
      }
    }
  }
  if (gx) guides.push({ from: gx, to: out });
  if (gy) guides.push({ from: gy, to: out });
  return { point: out, guides };
}

function pairDraft(ida: string, idb: string, a: Vec2, b: Vec2, strings: LiveString[]): Draft {
  const start = alignPoint(a, strings, []).point;
  return snapDraft(`${ida}+${idb}`, start, b, strings);
}

/** Bloqueo a horizontal/vertical y alineación con otras cuerdas. */
export function snapDraft(pointerId: string, a: Vec2, raw: Vec2, strings: LiveString[]): Draft {
  const dx = raw.x - a.x;
  const dy = raw.y - a.y;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const mod = ((angle % 90) + 90) % 90;
  const nearAxis = mod < ANGLE_SNAP_DEG || mod > 90 - ANGLE_SNAP_DEG;
  let b = { ...raw };
  const locked: ("x" | "y")[] = [];
  if (nearAxis && Math.hypot(dx, dy) > 24) {
    if (Math.abs(dx) >= Math.abs(dy)) {
      b.y = a.y;
      locked.push("y");
    } else {
      b.x = a.x;
      locked.push("x");
    }
  }
  const aligned = alignPoint(b, strings, locked);
  b = aligned.point;
  return { pointerId, a, b, guides: aligned.guides, axisLocked: locked.length > 0 };
}
