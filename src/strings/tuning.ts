const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

export function midiToFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

export function noteName(m: number): string {
  return `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
}

export type TuningMode = "guitar" | "length";

/** Afinación estándar: E2 A2 D3 G3 B3 E4. Más cuerdas siguen en cuartas. */
export const STANDARD = [40, 45, 50, 55, 59, 64];

export function guitarMidi(index: number): number {
  if (index < STANDARD.length) return STANDARD[index];
  return STANDARD[STANDARD.length - 1] + 5 * (index - STANDARD.length + 1);
}

/** Mi menor pentatónica: suena bien cualquier combinación. */
const SCALE = [0, 3, 5, 7, 10];
const LOW = 40; // E2
const HIGH = 76; // E5

/**
 * Como una cuerda real: la frecuencia es inversa a la longitud.
 * `reference` es la longitud (px) que suena como E2.
 */
export function lengthMidi(length: number, reference: number): number {
  const freq = midiToFreq(LOW) * (reference / Math.max(1, length));
  const raw = 69 + 12 * Math.log2(freq / 440);
  let best = LOW;
  let bestD = Infinity;
  for (let m = LOW; m <= HIGH; m++) {
    if (!SCALE.includes((m - LOW + 120) % 12)) continue;
    const d = Math.abs(m - raw);
    if (d < bestD) {
      bestD = d;
      best = m;
    }
  }
  return best;
}

/** Calibre visual (px) a partir de la nota: las graves son más gruesas y entorchadas. */
export function gaugeFor(midi: number): { width: number; wound: boolean } {
  const t = Math.min(1, Math.max(0, (midi - 40) / 30));
  return { width: 3.4 - 2.2 * t, wound: midi < 55 };
}
