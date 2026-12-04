const STORAGE_KEY = "alvision.camera";

export interface CameraInfo {
  deviceId: string;
  label: string;
}

export class Camera {
  stream: MediaStream | null = null;
  current: CameraInfo | null = null;

  constructor(readonly video: HTMLVideoElement) {}

  async list(): Promise<CameraInfo[]> {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === "videoinput")
      .map((d, i) => ({ deviceId: d.deviceId, label: cleanLabel(d.label) || `Cámara ${i + 1}` }));
  }

  /** Abre la cámara guardada o, si no hay, la integrada (evita Continuidad del iPhone). */
  async open(deviceId?: string): Promise<CameraInfo> {
    this.stop();
    const preferred = deviceId ?? readStored();
    const constraints = (id?: string): MediaStreamConstraints => ({
      audio: false,
      video: {
        ...(id ? { deviceId: { exact: id } } : {}),
        // 1080p: el video cubre toda la pantalla y en pantallas Retina 720p se ve borroso.
        // Si la cámara no llega, el navegador entrega la mayor resolución disponible.
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 60, min: 24 },
      },
    });
    try {
      this.stream = await navigator.mediaDevices.getUserMedia(constraints(preferred));
    } catch (err) {
      if (!preferred) throw err;
      this.stream = await navigator.mediaDevices.getUserMedia(constraints());
    }

    // Primera vez: si macOS eligió el iPhone, cambiar a la cámara integrada.
    if (!preferred) {
      const cams = await this.list();
      const activeId = this.stream.getVideoTracks()[0]?.getSettings().deviceId;
      const active = cams.find((c) => c.deviceId === activeId);
      const builtIn = cams.find((c) => !/iphone|continuity|desk view/i.test(c.label));
      if (active && builtIn && /iphone|continuity|desk view/i.test(active.label)) {
        return this.open(builtIn.deviceId);
      }
    }

    const track = this.stream.getVideoTracks()[0];
    const id = track.getSettings().deviceId ?? "";
    this.current = { deviceId: id, label: cleanLabel(track.label) };
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* almacenamiento no disponible */
    }
    this.video.srcObject = this.stream;
    await this.video.play();
    if (this.video.readyState < 2) {
      await new Promise<void>((r) => this.video.addEventListener("loadeddata", () => r(), { once: true }));
    }
    return this.current;
  }

  async next(): Promise<CameraInfo | null> {
    const cams = await this.list();
    if (cams.length < 2) return this.current;
    const i = cams.findIndex((c) => c.deviceId === this.current?.deviceId);
    return this.open(cams[(i + 1) % cams.length].deviceId);
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}

function readStored(): string | undefined {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function cleanLabel(label: string): string {
  return label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "").trim();
}
