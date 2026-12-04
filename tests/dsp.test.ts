import { describe, expect, it } from "vitest";
import { StringVoice, makeExcitation, mulberry32 } from "../src/audio/dsp";

const SR = 48000;

function render(voice: StringVoice, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(SR * seconds));
  for (let i = 0; i < out.length; i++) out[i] = voice.tick();
  return out;
}

/** Altura por autocorrelación normalizada con interpolación parabólica. */
function pitch(x: Float32Array, fmin = 60, fmax = 1200): number {
  const minLag = Math.floor(SR / fmax);
  const maxLag = Math.ceil(SR / fmin);
  const n = x.length - maxLag;
  const r = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    let e1 = 0;
    let e2 = 0;
    for (let i = 0; i < n; i++) {
      s += x[i] * x[i + lag];
      e1 += x[i] * x[i];
      e2 += x[i + lag] * x[i + lag];
    }
    r[lag] = s / Math.sqrt(e1 * e2 + 1e-12);
  }
  let max = -1;
  for (let lag = minLag; lag <= maxLag; lag++) max = Math.max(max, r[lag]);
  // Primer pico local cercano al máximo: evita elegir un múltiplo del período.
  let best = minLag;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (r[lag] >= 0.9 * max && r[lag] >= r[lag - 1] && r[lag] >= r[lag + 1]) {
      best = lag;
      break;
    }
  }
  const a = r[best - 1];
  const b = r[best];
  const c = r[best + 1];
  const shift = (0.5 * (a - c)) / (a - 2 * b + c);
  return SR / (best + shift);
}

const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

describe("síntesis de cuerda", () => {
  for (const f of [82.41, 110, 146.83, 196, 246.94, 329.63, 659.25]) {
    it(`afina ${f} Hz con error menor a 3 cents`, () => {
      const v = new StringVoice(SR, 3);
      v.pluck({ freq: f, amp: 0.3, pos: 0.2, pan: 0 });
      const y = render(v, 0.6);
      // Se mide después del ataque, cuando el "twang" de tensión se relajó.
      const measured = pitch(y.subarray(Math.round(SR * 0.3)));
      expect(Math.abs(cents(measured, f))).toBeLessThan(3);
    });
  }

  it("decae y se apaga, sin inestabilidad", () => {
    const v = new StringVoice(SR, 1);
    v.pluck({ freq: 196, amp: 1, pos: 0.15, pan: 0 });
    const y = render(v, 8);
    let peak = 0;
    for (const s of y) {
      expect(Number.isFinite(s)).toBe(true);
      peak = Math.max(peak, Math.abs(s));
    }
    expect(peak).toBeLessThan(2.5);
    const tail = y.subarray(y.length - SR / 10);
    const tailPeak = tail.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
    expect(tailPeak).toBeLessThan(peak * 0.02);
  });

  it("un ataque fuerte suena más que uno suave", () => {
    const rms = (amp: number) => {
      const v = new StringVoice(SR, 5);
      v.pluck({ freq: 110, amp, pos: 0.2, pan: 0 });
      const y = render(v, 0.3);
      return Math.sqrt(y.reduce((s, x) => s + x * x, 0) / y.length);
    };
    expect(rms(1)).toBeGreaterThan(rms(0.2) * 2);
  });

  it("la excitación no tiene continua y respeta la amplitud", () => {
    const e = makeExcitation(400, 0.7, 0.25, mulberry32(9));
    const mean = e.reduce((s, x) => s + x, 0) / e.length;
    const peak = e.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    expect(Math.abs(mean)).toBeLessThan(1e-6);
    expect(peak).toBeCloseTo(0.7, 5);
  });

  it("panorama: izquierda a la izquierda", () => {
    const v = new StringVoice(SR, 1);
    v.pluck({ freq: 110, amp: 0.5, pos: 0.3, pan: -1 });
    expect(v.gainL).toBeGreaterThan(0.99);
    expect(v.gainR).toBeLessThan(0.01);
  });
});
