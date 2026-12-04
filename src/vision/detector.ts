import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from "@mediapipe/tasks-vision";

const base = import.meta.env.BASE_URL;

/** MediaPipe Hand Landmarker en modo video, con delegado GPU (WebGL) y respaldo en CPU. */
export class HandDetector {
  private landmarker: HandLandmarker | null = null;
  private lastTs = 0;
  delegate: "GPU" | "CPU" = "GPU";

  async load(): Promise<void> {
    const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`);
    const make = (delegate: "GPU" | "CPU") =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}models/hand_landmarker.task`, delegate },
        runningMode: "VIDEO",
        numHands: 2,
        // Umbrales más bajos que los de fábrica: el seguimiento entre cuadros
        // es lo que da estabilidad; la detección de palma sólo arranca la pista.
        // (Subirlos hizo que las manos se perdieran más seguido.)
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.4,
      });
    try {
      this.landmarker = await make("GPU");
      this.delegate = "GPU";
    } catch {
      this.landmarker = await make("CPU");
      this.delegate = "CPU";
    }
  }

  detect(video: HTMLVideoElement, nowMs: number): HandLandmarkerResult | null {
    if (!this.landmarker) return null;
    let ts = Math.round(nowMs);
    if (ts <= this.lastTs) ts = this.lastTs + 1;
    this.lastTs = ts;
    return this.landmarker.detectForVideo(video, ts);
  }
}
