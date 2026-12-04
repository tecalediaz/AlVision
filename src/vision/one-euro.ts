/**
 * Filtro One Euro (Casiez et al., 2012): suaviza el temblor en reposo sin
 * agregar retardo en movimientos rápidos. Corte adaptativo según la velocidad.
 *
 * `scale` expresa la velocidad en unidades propias (p. ej. tamaños de palma por
 * segundo), así `beta` no depende de la resolución ni de la distancia a la cámara.
 */
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;

  constructor(
    private minCutoff = 1.0,
    private beta = 0.5,
    private dCutoff = 1.0,
  ) {}

  private static alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  filter(value: number, timeSec: number, scale = 1): number {
    if (this.x === null) {
      this.x = value;
      this.t = timeSec;
      return value;
    }
    const dt = Math.max(1e-4, timeSec - this.t);
    this.t = timeSec;
    const rawDx = (value - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + (this.beta * Math.abs(this.dx)) / Math.max(1e-9, scale);
    this.x += OneEuro.alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }

  get velocity(): number {
    return this.dx;
  }

  reset(): void {
    this.x = null;
    this.dx = 0;
  }
}

export class OneEuro2 {
  readonly fx: OneEuro;
  readonly fy: OneEuro;
  constructor(minCutoff: number, beta: number, dCutoff = 1) {
    this.fx = new OneEuro(minCutoff, beta, dCutoff);
    this.fy = new OneEuro(minCutoff, beta, dCutoff);
  }
  filter(x: number, y: number, t: number, scale = 1): { x: number; y: number } {
    return { x: this.fx.filter(x, t, scale), y: this.fy.filter(y, t, scale) };
  }
}
