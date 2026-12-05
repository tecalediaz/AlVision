import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { bounds, FACE_OVAL, LEFT_BROW, LEFT_EYE, LIPS, RIGHT_BROW, RIGHT_EYE, scaled } from "./face-geometry";
import type { Vec2 } from "./hands";

const base = import.meta.env.BASE_URL;

/**
 * Rostro con MediaPipe Face Landmarker (modo video, una cara).
 * Arma dos máscaras en coordenadas de la imagen sin espejar:
 *  - piel: óvalo de la cara sin ojos, cejas ni boca (se suaviza y se aclara);
 *  - rasgos: ojos y cejas (se les devuelve nitidez).
 */
export class FaceTracker {
  private landmarker: FaceLandmarker | null = null;
  private lastTs = 0;
  private points: Vec2[] | null = null;
  delegate: "GPU" | "CPU" = "GPU";
  /** Ancho del último rostro detectado, en píxeles del video. */
  width = 0;
  /** Último cuadro con rostro (ms). */
  seenAt = -Infinity;

  readonly skin = document.createElement("canvas");
  readonly features = document.createElement("canvas");
  /** Cambia cada vez que se redibujan las máscaras. */
  version = 0;

  get ready(): boolean {
    return this.landmarker !== null;
  }

  async load(): Promise<void> {
    const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`);
    const make = (delegate: "GPU" | "CPU") =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}models/face_landmarker.task`, delegate },
        runningMode: "VIDEO",
        numFaces: 1,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    try {
      this.landmarker = await make("GPU");
      this.delegate = "GPU";
    } catch {
      this.landmarker = await make("CPU");
      this.delegate = "CPU";
    }
  }

  /** Detecta el rostro y actualiza las máscaras. Devuelve true si hay rostro. */
  detect(video: HTMLVideoElement, nowMs: number): boolean {
    if (!this.landmarker) return false;
    let ts = Math.round(nowMs);
    if (ts <= this.lastTs) ts = this.lastTs + 1;
    this.lastTs = ts;

    const result = this.landmarker.detectForVideo(video, ts);
    const lm = result.faceLandmarks[0];
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!lm || !vw || !vh) {
      // Se conservan el ancho y las máscaras: el retoque se desvanece sobre la última cara.
      this.points = null;
      return false;
    }

    const raw = lm.map((p) => ({ x: p.x * vw, y: p.y * vh }));
    // Suavizado temporal liviano: la máscara no tiembla y sigue el movimiento.
    if (this.points && this.points.length === raw.length) {
      const prev = this.points;
      this.points = raw.map((p, i) => ({ x: prev[i].x + (p.x - prev[i].x) * 0.6, y: prev[i].y + (p.y - prev[i].y) * 0.6 }));
    } else {
      this.points = raw;
    }
    this.seenAt = nowMs;
    this.drawMasks(vw, vh);
    return true;
  }

  private drawMasks(vw: number, vh: number): void {
    const pts = this.points;
    if (!pts) return;
    // Máscaras a un cuarto de resolución: alcanzan porque los bordes van difuminados.
    const mw = Math.max(1, Math.round(vw / 4));
    const mh = Math.max(1, Math.round(vh / 4));
    for (const c of [this.skin, this.features]) {
      if (c.width !== mw || c.height !== mh) {
        c.width = mw;
        c.height = mh;
      }
    }
    const k = mw / vw;
    const poly = (idx: number[]) => idx.map((i) => ({ x: pts[i].x * k, y: pts[i].y * k }));
    const oval = poly(FACE_OVAL);
    const box = bounds(oval);
    this.width = box.w / k;
    const feather = Math.max(1.5, box.w * 0.05);

    const fill = (ctx: CanvasRenderingContext2D, p: Vec2[]) => {
      ctx.beginPath();
      p.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.fill();
    };

    const skin = this.skin.getContext("2d")!;
    skin.globalCompositeOperation = "source-over";
    skin.clearRect(0, 0, mw, mh);
    skin.filter = `blur(${feather}px)`;
    skin.fillStyle = "#fff";
    fill(skin, scaled(oval, 0.94));
    skin.globalCompositeOperation = "destination-out";
    skin.filter = `blur(${feather * 0.5}px)`;
    fill(skin, scaled(poly(RIGHT_EYE), 1.45));
    fill(skin, scaled(poly(LEFT_EYE), 1.45));
    fill(skin, scaled(poly(RIGHT_BROW), 1.25));
    fill(skin, scaled(poly(LEFT_BROW), 1.25));
    fill(skin, scaled(poly(LIPS), 1.12));

    const feat = this.features.getContext("2d")!;
    feat.clearRect(0, 0, mw, mh);
    feat.filter = `blur(${feather * 0.5}px)`;
    feat.fillStyle = "#fff";
    fill(feat, scaled(poly(RIGHT_EYE), 1.6));
    fill(feat, scaled(poly(LEFT_EYE), 1.6));
    fill(feat, scaled(poly(RIGHT_BROW), 1.3));
    fill(feat, scaled(poly(LEFT_BROW), 1.3));

    this.version++;
  }
}
