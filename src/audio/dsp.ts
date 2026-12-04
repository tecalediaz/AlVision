/**
 * Síntesis física de cuerda pulsada.
 *
 * Guía de onda digital (Karplus-Strong extendido, Jaffe & Smith):
 *  - línea de retardo con lectura fraccional (Hermite cúbica) → afinación exacta
 *    y modulación suave de altura (el "twang" de tensión al pulsar fuerte);
 *  - filtro de pérdidas de un cero con brillo variable y ganancia por período
 *    calculada a partir del T60 deseado;
 *  - excitación = desplazamiento triangular en el punto de pulsación + ruido
 *    filtrado por la velocidad del ataque, con filtro peine de posición;
 *  - dos polarizaciones levemente desafinadas que generan el batido natural
 *    de una cuerda real;
 *  - transitorio de púa directo a la salida.
 *
 * Este módulo no depende de la Web Audio API: se usa dentro del AudioWorklet
 * y también en las pruebas.
 */

export type Rng = () => number;

/** PRNG determinista (mulberry32). */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Waveguide {
  private buf: Float32Array;
  private mask: number;
  private w = 0;
  private prev = 0;
  /** Retardo base de la línea (muestras), sin contar el filtro de pérdidas. */
  delay = 100;
  /** Coeficiente del filtro de pérdidas: 0 = brillante, 0.5 = oscuro. */
  s = 0.5;
  /** Ganancia por pasada del lazo. */
  rho = 0.995;

  constructor(maxDelay: number) {
    let size = 1;
    while (size < maxDelay + 8) size <<= 1;
    this.buf = new Float32Array(size);
    this.mask = size - 1;
  }

  tune(sampleRate: number, freq: number, t60: number, s: number): void {
    this.s = s;
    // El filtro de un cero agrega s muestras de retardo de grupo.
    this.delay = Math.max(4, sampleRate / freq - s);
    this.rho = Math.min(0.99995, Math.pow(10, -3 / (freq * t60)));
  }

  /** Suma la excitación en la ventana que se leerá durante el próximo período. */
  excite(e: Float32Array, keep: number): void {
    const n = e.length;
    const start = this.w - Math.round(this.delay);
    for (let i = 0; i < this.buf.length; i++) this.buf[i] *= keep;
    for (let i = 0; i < n; i++) {
      const k = (start + i) & this.mask;
      this.buf[k] += e[i];
    }
  }

  /** Avanza una muestra. `stretch` < 1 acorta el retardo (sube la altura). */
  tick(stretch: number): number {
    const d = this.delay * stretch;
    const r = this.w - d;
    const i = Math.floor(r);
    const f = r - i;
    const m = this.mask;
    const b = this.buf;
    const p0 = b[(i - 1) & m];
    const p1 = b[i & m];
    const p2 = b[(i + 1) & m];
    const p3 = b[(i + 2) & m];
    // Catmull-Rom (Hermite cúbica)
    const c1 = 0.5 * (p2 - p0);
    const c2 = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3;
    const c3 = 0.5 * (p3 - p0) + 1.5 * (p1 - p2);
    const y = ((c3 * f + c2) * f + c1) * f + p1;

    const lp = (1 - this.s) * y + this.s * this.prev;
    this.prev = y;
    b[this.w] = lp * this.rho;
    this.w = (this.w + 1) & m;
    return y;
  }

  clear(): void {
    this.buf.fill(0);
    this.prev = 0;
  }
}

export interface PluckParams {
  freq: number;
  /** 0..1, intensidad del ataque. */
  amp: number;
  /** 0..1, posición de la púa a lo largo de la cuerda. */
  pos: number;
  /** -1..1 */
  pan: number;
}

/** Construye la excitación inicial para un período de `n` muestras. */
export function makeExcitation(n: number, amp: number, pos: number, rng: Rng): Float32Array {
  const e = new Float32Array(n);
  const p = Math.min(0.94, Math.max(0.06, pos));
  const noise = new Float32Array(n);
  for (let i = 0; i < n; i++) noise[i] = rng() * 2 - 1;
  // Filtro peine de posición sobre el ruido: anula los armónicos con nodo en la púa.
  const P = Math.max(1, Math.round(p * n));
  for (let i = n - 1; i >= P; i--) noise[i] -= noise[i - P];

  const softness = 1 - amp; // ataque suave → excitación más oscura
  const noiseMix = 0.25 + 0.3 * amp;
  for (let i = 0; i < n; i++) {
    const x = i / n;
    const tri = x < p ? x / p : (1 - x) / (1 - p);
    e[i] = (1 - noiseMix) * tri + noiseMix * 0.5 * noise[i];
  }
  // Pasabajos de un polo, ida y vuelta (fase cero), dependiente de la intensidad.
  const a = 0.15 + 0.7 * softness;
  let z = e[0];
  for (let i = 0; i < n; i++) z = e[i] = z + (1 - a) * (e[i] - z);
  z = e[n - 1];
  for (let i = n - 1; i >= 0; i--) z = e[i] = z + (1 - a) * (e[i] - z);

  let mean = 0;
  for (let i = 0; i < n; i++) mean += e[i];
  mean /= n;
  let peak = 1e-9;
  for (let i = 0; i < n; i++) {
    e[i] -= mean;
    peak = Math.max(peak, Math.abs(e[i]));
  }
  const g = amp / peak;
  for (let i = 0; i < n; i++) e[i] *= g;
  return e;
}

/** Tiempo de decaimiento (s) a −60 dB según la frecuencia: las graves suenan más. */
export function t60For(freq: number): number {
  return Math.min(9, Math.max(1.6, 7 * Math.sqrt(110 / freq)));
}

/** Brillo del filtro de pérdidas: las cuerdas agudas son más brillantes. */
export function lossFor(freq: number): number {
  const t = Math.min(1, Math.max(0, Math.log2(freq / 82) / 3));
  return 0.42 - 0.22 * t;
}

const DETUNE = 1.0007;

export class StringVoice {
  readonly main: Waveguide;
  readonly second: Waveguide;
  private rng: Rng;
  private sr: number;
  private freq = 110;
  private glide = 0;
  private glideDecay: number;
  private glideDepth = 0;
  private click: Float32Array | null = null;
  private clickAt = 0;
  private dcX = 0;
  private dcY = 0;
  private energy = 0;
  gainL = 0.7071;
  gainR = 0.7071;
  idleSamples = 0;

  constructor(sampleRate: number, seed = 1) {
    this.sr = sampleRate;
    const maxDelay = Math.ceil(sampleRate / 30);
    this.main = new Waveguide(maxDelay);
    this.second = new Waveguide(maxDelay);
    this.rng = mulberry32(seed);
    this.glideDecay = Math.exp(-1 / (0.09 * sampleRate));
  }

  pluck(p: PluckParams): void {
    const amp = Math.min(1, Math.max(0.05, p.amp));
    this.freq = p.freq;
    const t60 = t60For(p.freq);
    const s = lossFor(p.freq) + 0.08 * (1 - amp);
    this.main.tune(this.sr, p.freq, t60, s);
    this.second.tune(this.sr, p.freq * DETUNE, t60 * 0.85, Math.min(0.5, s + 0.04));

    const n = Math.max(4, Math.round(this.main.delay));
    // Volver a pulsar apaga en parte la vibración anterior, como un dedo real.
    this.main.excite(makeExcitation(n, amp, p.pos, this.rng), 0.3);
    this.second.excite(makeExcitation(n, amp * 0.35, p.pos * 0.97, this.rng), 0.3);

    // Tensión: un ataque fuerte sube la altura unos cents y se relaja.
    this.glide = 1;
    this.glideDepth = 0.0045 * amp * amp;

    // Transitorio de la púa (~3 ms de ruido pasaaltos).
    const len = Math.round(0.003 * this.sr);
    const click = new Float32Array(len);
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const x = this.rng() * 2 - 1;
      click[i] = (x - prev) * (1 - i / len) * 0.12 * amp;
      prev = x;
    }
    this.click = click;
    this.clickAt = 0;

    const angle = ((Math.max(-1, Math.min(1, p.pan)) + 1) * Math.PI) / 4;
    this.gainL = Math.cos(angle);
    this.gainR = Math.sin(angle);
    this.idleSamples = 0;
    this.energy = amp;
  }

  /** Apaga la cuerda rápidamente (palma sobre la cuerda). */
  damp(): void {
    this.main.rho *= 0.985;
    this.second.rho *= 0.985;
  }

  tick(): number {
    const stretch = 1 - this.glideDepth * this.glide;
    this.glide *= this.glideDecay;
    let y = this.main.tick(stretch) + 0.6 * this.second.tick(stretch);
    if (this.click) {
      y += this.click[this.clickAt++];
      if (this.clickAt >= this.click.length) this.click = null;
    }
    // Bloqueo de continua
    const out = y - this.dcX + 0.995 * this.dcY;
    this.dcX = y;
    this.dcY = out;
    this.energy = 0.999 * this.energy + 0.001 * Math.abs(out);
    if (this.energy < 1e-5) this.idleSamples++;
    else this.idleSamples = 0;
    return out;
  }

  get active(): boolean {
    return this.idleSamples < this.sr * 0.25;
  }

  get frequency(): number {
    return this.freq;
  }
}
