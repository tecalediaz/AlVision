import type { Vec2 } from "../vision/hands";
import { dist } from "./geometry";
import { gaugeFor, guitarMidi, lengthMidi, midiToFreq, noteName, type TuningMode } from "./tuning";

/** Cuerda guardada en coordenadas normalizadas del escenario (0..1). */
export interface StoredString {
  id: string;
  a: Vec2;
  b: Vec2;
}

export interface LiveString {
  id: string;
  a: Vec2; // px
  b: Vec2; // px
  midi: number;
  freq: number;
  note: string;
  width: number;
  wound: boolean;
  length: number;
}

const KEY = "alvision.strings.v1";
export const MAX_STRINGS = 12;

export class StringSet {
  private items: StoredString[] = [];
  tuning: TuningMode = "guitar";
  private counter = 0;

  constructor(private storage: Storage | null = safeStorage()) {
    this.load();
  }

  get count(): number {
    return this.items.length;
  }

  get stored(): readonly StoredString[] {
    return this.items;
  }

  add(a: Vec2, b: Vec2, w: number, h: number): StoredString | null {
    if (this.items.length >= MAX_STRINGS) return null;
    const s: StoredString = {
      id: `s${Date.now().toString(36)}${(this.counter++).toString(36)}`,
      a: { x: a.x / w, y: a.y / h },
      b: { x: b.x / w, y: b.y / h },
    };
    this.items.push(s);
    this.save();
    return s;
  }

  remove(id: string): void {
    this.items = this.items.filter((s) => s.id !== id);
    this.save();
  }

  pop(): StoredString | undefined {
    const s = this.items.pop();
    this.save();
    return s;
  }

  clear(): void {
    this.items = [];
    this.save();
  }

  /** Cuerdas en píxeles con su afinación resuelta. */
  resolve(w: number, h: number): LiveString[] {
    const reference = lengthReference(w, h);
    return this.items.map((s, i) => {
      const a = { x: s.a.x * w, y: s.a.y * h };
      const b = { x: s.b.x * w, y: s.b.y * h };
      const length = dist(a, b);
      const midi = this.tuning === "guitar" ? guitarMidi(i) : lengthMidi(length, reference);
      const g = gaugeFor(midi);
      return {
        id: s.id,
        a,
        b,
        midi,
        freq: midiToFreq(midi),
        note: noteName(midi),
        width: g.width,
        wound: g.wound,
        length,
      };
    });
  }

  /** Nota que tendría una cuerda nueva (para la vista previa). */
  previewNote(length: number, w: number, h: number): string {
    const midi =
      this.tuning === "guitar"
        ? guitarMidi(this.items.length)
        : lengthMidi(length, lengthReference(w, h));
    return noteName(midi);
  }

  private load(): void {
    try {
      const raw = this.storage?.getItem(KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as { strings?: StoredString[]; tuning?: TuningMode };
      if (Array.isArray(data.strings)) this.items = data.strings.slice(0, MAX_STRINGS);
      if (data.tuning === "guitar" || data.tuning === "length") this.tuning = data.tuning;
    } catch {
      /* datos corruptos: empezar vacío */
    }
  }

  save(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify({ strings: this.items, tuning: this.tuning }));
    } catch {
      /* almacenamiento no disponible */
    }
  }
}

/** Longitud que suena como E2: una cuerda que cruza casi toda la pantalla. */
export function lengthReference(w: number, h: number): number {
  return 0.7 * Math.hypot(w, h);
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
