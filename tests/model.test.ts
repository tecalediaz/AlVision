import { describe, expect, it } from "vitest";
import { StringSet, lengthReference } from "../src/strings/model";
import { guitarMidi, lengthMidi, noteName } from "../src/strings/tuning";

describe("afinación", () => {
  it("las seis primeras cuerdas son Mi La Re Sol Si Mi", () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => noteName(guitarMidi(i)))).toEqual(["E2", "A2", "D3", "G3", "B3", "E4"]);
  });

  it("por largo: más corta, más aguda, siempre dentro de la escala", () => {
    const ref = lengthReference(1440, 900);
    const notes = [1.0, 0.7, 0.5, 0.3, 0.15].map((k) => lengthMidi(ref * k, ref));
    for (let i = 1; i < notes.length; i++) expect(notes[i]).toBeGreaterThan(notes[i - 1]);
    expect(notes[0]).toBe(40);
    for (const m of notes) expect([0, 3, 5, 7, 10]).toContain((m - 40) % 12);
  });
});

describe("conjunto de cuerdas", () => {
  it("guarda en coordenadas relativas y sobrevive a un cambio de tamaño", () => {
    const set = new StringSet(null);
    set.add({ x: 100, y: 200 }, { x: 900, y: 200 }, 1000, 800);
    const [s] = set.resolve(2000, 1600);
    expect(s.a).toEqual({ x: 200, y: 400 });
    expect(s.b).toEqual({ x: 1800, y: 400 });
    expect(s.note).toBe("E2");
  });
});
