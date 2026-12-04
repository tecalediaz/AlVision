import type { Draft } from "../strings/interaction";
import type { LiveString } from "../strings/model";
import { dist, segmentDistance } from "../strings/geometry";
import { HAND_CONNECTIONS, LM, type TrackedHand, type Vec2 } from "../vision/hands";

interface Vibration {
  t0: number;
  amp: number;
  pos: number;
}
interface Ripple {
  at: Vec2;
  t0: number;
  amp: number;
}

const ACCENT = [47, 95, 240] as const; // azul de señal
const STEEL = [196, 201, 208] as const;
const SEGMENTS = 64;
const MODES = 5;

export interface Frame {
  strings: LiveString[];
  hands: TrackedHand[];
  drafts: Draft[];
  previewNote: (length: number) => string;
  mouse: Vec2 | null;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private vib = new Map<string, Vibration[]>();
  private ripples: Ripple[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
    if (!ctx) throw new Error("Canvas 2D no disponible");
    this.ctx = ctx;
    this.resize();
  }

  get width(): number {
    return this.w;
  }
  get height(): number {
    return this.h;
  }

  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  pluck(stringId: string, pos: number, amp: number, at: Vec2, now: number): void {
    const list = (this.vib.get(stringId) ?? []).filter((v) => now - v.t0 < 2500).slice(-3);
    list.push({ t0: now, amp, pos });
    this.vib.set(stringId, list);
    this.ripples.push({ at, t0: now, amp });
  }

  forget(stringId: string): void {
    this.vib.delete(stringId);
  }

  draw(f: Frame, now: number): void {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);

    const tips: Vec2[] = f.hands.filter((h) => !h.stale && !h.pinching).map((h) => h.tip);
    if (f.mouse) tips.push(f.mouse);

    for (const s of f.strings) this.drawString(s, now, tips);
    this.drawRipples(now);
    for (const d of f.drafts) this.drawDraft(d, f.previewNote);
    for (const h of f.hands) this.drawHand(h);
  }

  private energy(id: string, now: number): number {
    const list = this.vib.get(id);
    if (!list) return 0;
    let e = 0;
    for (const v of list) e += v.amp * Math.exp(-(now - v.t0) / 650);
    return Math.min(1, e);
  }

  private drawString(s: LiveString, now: number, tips: Vec2[]): void {
    const c = this.ctx;
    const dx = s.b.x - s.a.x;
    const dy = s.b.y - s.a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    // Desplazamiento: suma de modos de una cuerda ideal pulsada en `pos`.
    const disp = new Float32Array(SEGMENTS + 1);
    const list = this.vib.get(s.id);
    if (list) {
      const scale = Math.min(14, 6 + len / 60);
      const fv = 7 + s.freq / 45; // frecuencia visual (submuestreada a propósito)
      const tau = 0.4 + 120 / s.freq;
      for (const v of list) {
        const age = (now - v.t0) / 1000;
        const env = v.amp * Math.exp(-age / tau) * scale;
        if (env < 0.05) continue;
        const p = v.pos;
        const norm = 2 / (Math.PI * Math.PI * p * (1 - p));
        for (let k = 1; k <= MODES; k++) {
          const ck = (norm * Math.sin(k * Math.PI * p) * Math.cos(2 * Math.PI * k * fv * age)) / (k * k);
          const damp = Math.exp((-age * (k - 1)) / tau);
          for (let i = 1; i < SEGMENTS; i++) {
            disp[i] += env * ck * damp * Math.sin((k * Math.PI * i) / SEGMENTS);
          }
        }
      }
    }

    const energy = this.energy(s.id, now);
    let hover = 0;
    for (const t of tips) {
      const d = segmentDistance(t, s.a, s.b);
      hover = Math.max(hover, 1 - Math.min(1, d / 60));
    }

    const path = new Path2D();
    for (let i = 0; i <= SEGMENTS; i++) {
      const u = i / SEGMENTS;
      const x = s.a.x + dx * u + nx * disp[i];
      const y = s.a.y + dy * u + ny * disp[i];
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }

    const mix = (a: readonly number[], b: readonly number[], t: number) =>
      a.map((v, i) => Math.round(v + (b[i] - v) * t));
    const glow = Math.max(energy, hover * 0.35);

    c.lineCap = "round";
    c.lineJoin = "round";

    // Halo
    if (glow > 0.01) {
      c.save();
      c.shadowColor = `rgba(${ACCENT.join(",")},${0.85 * glow})`;
      c.shadowBlur = 18 + 22 * energy;
      c.strokeStyle = `rgba(${ACCENT.join(",")},${0.35 * glow})`;
      c.lineWidth = s.width + 4;
      c.stroke(path);
      c.restore();
    }

    // Sombra proyectada (da volumen sobre el video)
    c.save();
    c.translate(0, 2);
    c.strokeStyle = "rgba(0,0,0,0.45)";
    c.lineWidth = s.width + 1.5;
    c.stroke(path);
    c.restore();

    // Cuerpo metálico
    const [r, g, b] = mix(STEEL, ACCENT, energy * 0.75);
    c.strokeStyle = `rgb(${r},${g},${b})`;
    c.lineWidth = s.width;
    c.stroke(path);

    // Entorchado de las graves
    if (s.wound) {
      c.save();
      c.setLineDash([1.1, 1.6]);
      c.strokeStyle = "rgba(18,22,30,0.55)";
      c.lineWidth = s.width;
      c.stroke(path);
      c.restore();
    }
    // Brillo especular
    c.strokeStyle = `rgba(255,255,255,${0.35 + 0.4 * energy})`;
    c.lineWidth = Math.max(0.6, s.width * 0.28);
    c.stroke(path);

    // Clavijas
    for (const e of [s.a, s.b]) {
      c.beginPath();
      c.arc(e.x, e.y, 5.5, 0, Math.PI * 2);
      c.fillStyle = "#0d0d0f";
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = `rgba(${ACCENT.join(",")},${0.55 + 0.45 * energy})`;
      c.stroke();
    }

    // Nota
    const lx = s.a.x - (dx / len) * 16 + nx * 0;
    const ly = s.a.y - (dy / len) * 16;
    c.font = "600 12px 'Schibsted Grotesk', 'Helvetica Neue', sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = `rgba(242,242,242,${0.55 + 0.45 * Math.max(energy, hover)})`;
    c.fillText(s.note, lx - (dx / len) * 10, ly - (dy / len) * 10);
  }

  private drawRipples(now: number): void {
    const c = this.ctx;
    this.ripples = this.ripples.filter((r) => now - r.t0 < 600);
    for (const r of this.ripples) {
      const k = (now - r.t0) / 600;
      c.beginPath();
      c.arc(r.at.x, r.at.y, 6 + k * (30 + 40 * r.amp), 0, Math.PI * 2);
      c.strokeStyle = `rgba(${ACCENT.join(",")},${(1 - k) * 0.6 * (0.4 + r.amp)})`;
      c.lineWidth = 2 * (1 - k) + 0.5;
      c.stroke();
    }
  }

  private drawDraft(d: Draft, previewNote: (length: number) => string): void {
    const c = this.ctx;
    const length = dist(d.a, d.b);
    const valid = length >= 80;

    c.save();
    c.setLineDash([2, 6]);
    c.lineWidth = 1;
    c.strokeStyle = "rgba(242,242,242,0.35)";
    for (const g of d.guides) {
      c.beginPath();
      c.moveTo(g.from.x, g.from.y);
      c.lineTo(g.to.x, g.to.y);
      c.stroke();
    }
    c.restore();

    c.save();
    c.lineCap = "round";
    c.setLineDash(valid ? [] : [6, 6]);
    c.shadowColor = `rgba(${ACCENT.join(",")},0.7)`;
    c.shadowBlur = valid ? 16 : 0;
    c.strokeStyle = valid ? `rgba(${ACCENT.join(",")},0.95)` : "rgba(242,242,242,0.5)";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(d.a.x, d.a.y);
    c.lineTo(d.b.x, d.b.y);
    c.stroke();
    c.restore();

    for (const e of [d.a, d.b]) {
      c.beginPath();
      c.arc(e.x, e.y, 5, 0, Math.PI * 2);
      c.fillStyle = `rgba(${ACCENT.join(",")},1)`;
      c.fill();
    }

    if (valid) {
      const mx = (d.a.x + d.b.x) / 2;
      const my = (d.a.y + d.b.y) / 2;
      const label = `${previewNote(length)}${d.axisLocked ? "  ·  recta" : ""}`;
      c.font = "600 12px 'Schibsted Grotesk', 'Helvetica Neue', sans-serif";
      const w = c.measureText(label).width + 16;
      c.fillStyle = "rgba(13,13,15,0.92)";
      roundRect(c, mx - w / 2, my - 32, w, 22, 11);
      c.fill();
      c.fillStyle = "rgb(139,166,255)";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(label, mx, my - 21);
    }
  }

  private drawHand(h: TrackedHand): void {
    const c = this.ctx;
    const alpha = h.stale ? 0.25 : 1;
    const p = h.points;

    c.save();
    c.globalAlpha = alpha;
    c.lineCap = "round";
    c.strokeStyle = "rgba(242,242,242,0.28)";
    c.lineWidth = 1.5;
    c.beginPath();
    for (const [i, j] of HAND_CONNECTIONS) {
      c.moveTo(p[i].x, p[i].y);
      c.lineTo(p[j].x, p[j].y);
    }
    c.stroke();
    c.fillStyle = "rgba(242,242,242,0.5)";
    for (const q of p) {
      c.beginPath();
      c.arc(q.x, q.y, 2, 0, Math.PI * 2);
      c.fill();
    }

    if (h.pinching) {
      const q = h.pinchPoint;
      c.shadowColor = `rgba(${ACCENT.join(",")},0.9)`;
      c.shadowBlur = 16;
      c.beginPath();
      c.arc(q.x, q.y, 7, 0, Math.PI * 2);
      c.fillStyle = `rgb(${ACCENT.join(",")})`;
      c.fill();
    } else {
      // Anillo de la púa: se cierra a medida que se acerca el pellizco.
      const q = h.tip;
      const r = 16 - 9 * h.pinchAmount;
      c.beginPath();
      c.arc(q.x, q.y, 4, 0, Math.PI * 2);
      c.fillStyle = "rgba(255,255,255,0.95)";
      c.fill();
      c.beginPath();
      c.arc(q.x, q.y, r, 0, Math.PI * 2);
      c.strokeStyle = `rgba(${ACCENT.join(",")},${0.35 + 0.6 * h.pinchAmount})`;
      c.lineWidth = 2;
      c.stroke();
      // Pulgar
      const th = p[LM.THUMB_TIP];
      c.beginPath();
      c.arc(th.x, th.y, 3, 0, Math.PI * 2);
      c.fillStyle = `rgba(${ACCENT.join(",")},${0.3 + 0.6 * h.pinchAmount})`;
      c.fill();
    }
    c.restore();
  }
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
