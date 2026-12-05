import { describe, expect, it } from "vitest";
import {
  bounds,
  FACE_OVAL,
  LEFT_BROW,
  LEFT_EYE,
  LIPS,
  RIGHT_BROW,
  RIGHT_EYE,
  scaled,
} from "../src/vision/face-geometry";

const CONTOURS = { FACE_OVAL, RIGHT_EYE, LEFT_EYE, RIGHT_BROW, LEFT_BROW, LIPS };

describe("contornos de la malla facial", () => {
  it("usan índices válidos de los 478 puntos, sin repetir", () => {
    for (const [name, idx] of Object.entries(CONTOURS)) {
      expect(idx.every((i) => Number.isInteger(i) && i >= 0 && i < 478), name).toBe(true);
      expect(new Set(idx).size, name).toBe(idx.length);
    }
  });

  it("ojos, cejas y boca no comparten puntos con el óvalo", () => {
    const oval = new Set(FACE_OVAL);
    for (const idx of [RIGHT_EYE, LEFT_EYE, RIGHT_BROW, LEFT_BROW, LIPS]) {
      expect(idx.some((i) => oval.has(i))).toBe(false);
    }
  });
});

describe("geometría de máscaras", () => {
  const square = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];

  it("escala un polígono desde su centro", () => {
    expect(scaled(square, 0.5)).toEqual([
      { x: 2.5, y: 2.5 },
      { x: 7.5, y: 2.5 },
      { x: 7.5, y: 7.5 },
      { x: 2.5, y: 7.5 },
    ]);
  });

  it("calcula la caja que contiene los puntos", () => {
    expect(bounds(scaled(square, 2))).toEqual({ x: -5, y: -5, w: 20, h: 20 });
  });
});
