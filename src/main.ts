import { AudioEngine } from "./audio/engine";
import { Renderer } from "./render/renderer";
import { Retouch } from "./render/retouch";
import { dist, segmentDistance } from "./strings/geometry";
import { InteractionController, type InteractionEvent, type Pointer } from "./strings/interaction";
import { MAX_STRINGS, StringSet, type LiveString } from "./strings/model";
import type { TuningMode } from "./strings/tuning";
import { fmtHz, fmtPoint, handSide, modeLabel, renderReadout, type ReadoutGroup } from "./ui/readout";
import { Camera } from "./vision/camera";
import { HandDetector } from "./vision/detector";
import { FaceTracker } from "./vision/face";
import { HandTracker, type RawHand, type TrackedHand, type Vec2 } from "./vision/hands";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const video = $<HTMLVideoElement>("video");
const faceCanvas = $<HTMLCanvasElement>("face");
const canvas = $<HTMLCanvasElement>("canvas");
const statusEl = $("status");
const statusText = $("status-text");
const hintEl = $("hint");
const intro = $("intro");
const introError = $("intro-error");
const btnStart = $<HTMLButtonElement>("btn-start");
const btnMouse = $<HTMLButtonElement>("btn-mouse");
const btnUndo = $<HTMLButtonElement>("btn-undo");
const btnClear = $<HTMLButtonElement>("btn-clear");
const btnVideo = $<HTMLButtonElement>("btn-video");
const btnCamera = $<HTMLButtonElement>("btn-camera");
const volume = $<HTMLInputElement>("volume");
const countEl = $("count");
const readoutEl = $("readout");
const tuningButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-tuning]"));

const strings = new StringSet();
const renderer = new Renderer(canvas);
const audio = new AudioEngine();
const camera = new Camera(video);
const detector = new HandDetector();
const tracker = new HandTracker();
const controller = new InteractionController((p) => !!handTarget(p));
const face = new FaceTracker();

let live: LiveString[] = strings.resolve(renderer.width, renderer.height);
let hands: TrackedHand[] = [];
let mouse: Vec2 | null = null;
let running = false;
let cameraOn = false;
let detectFps = 0;
let plucked = false;
/** Tiempo de inferencia del modelo por cuadro (ms, suavizado). */
let inferMs = 0;
let plucks = 0;
let lastPluck: { note: string; freq: number; amp: number } | null = null;
/** Última vez que sonó cada cuerda, para encenderla en el panel. */
const soundedAt = new Map<string, number>();
/** Rostro: inferencia (ms), cuadros por segundo e intensidad del retoque (0..1). */
let faceMs = 0;
let faceFps = 0;
let faceFrames = 0;
let faceTick = 0;
let faceAmount = 0;
let retouchAt = 0;
let retouchFailed = false;

/** En móviles la app no corre: sólo se muestra el aviso de escritorio. */
const MOBILE = matchMedia("(max-width: 760px), (hover: none) and (pointer: coarse)").matches;

// El modelo (~8 MB + runtime WASM) se precarga mientras se lee la introducción.
let detectorReady: Promise<void> | null = MOBILE ? null : detector.load();
detectorReady?.catch(() => undefined);

// Retoque de rostro: siempre activo. Si falta WebGL2 o el modelo no carga, se ve la cámara tal cual.
const retouch = MOBILE ? null : Retouch.create(faceCanvas);
if (retouch) face.load().catch((err) => console.warn("Sin modelo de rostro:", err));


/* ───────────── Estado y pistas ───────────── */

function setStatus(state: "off" | "search" | "live" | "error", text: string): void {
  statusEl.dataset.state = state;
  statusText.textContent = text;
}

let hintTimer = 0;
function hint(text: string, ms = 0): void {
  window.clearTimeout(hintTimer);
  if (text) hintEl.textContent = text;
  hintEl.classList.toggle("show", text.length > 0);
  if (ms > 0) hintTimer = window.setTimeout(() => hintEl.classList.remove("show"), ms);
}

function refreshHint(): void {
  if (!running) return;
  if (strings.count === 0) {
    hint(cameraOn ? "Pellizcá con las dos manos y separalas" : "Arrastrá para tender una cuerda");
  } else if (!plucked) {
    hint(cameraOn ? "Cruzá la cuerda con el índice" : "Cruzá la cuerda con el cursor");
  } else {
    hint("");
  }
}

function refreshStrings(): void {
  live = strings.resolve(renderer.width, renderer.height);
  countEl.textContent = `${strings.count}/${MAX_STRINGS}`;
  btnUndo.disabled = strings.count === 0;
  btnClear.disabled = strings.count === 0;
  for (const b of tuningButtons) b.setAttribute("aria-checked", String(b.dataset.tuning === strings.tuning));
}

/* ───────────── Coordenadas ───────────── */

/** Imagen normalizada → píxeles del escenario (object-fit: cover y espejo). */
function toScreen(x: number, y: number): Vec2 {
  const W = renderer.width;
  const H = renderer.height;
  const vw = video.videoWidth || 16;
  const vh = video.videoHeight || 9;
  const s = Math.max(W / vw, H / vh);
  const dw = vw * s;
  const dh = vh * s;
  return { x: W - ((W - dw) / 2 + x * dw), y: (H - dh) / 2 + y * dh };
}

/* ───────────── Eventos de interacción ───────────── */

function pan(x: number): number {
  return Math.max(-0.8, Math.min(0.8, (x / renderer.width) * 2 - 1));
}

function handle(events: InteractionEvent[], now: number): void {
  for (const e of events) {
    switch (e.type) {
      case "pluck": {
        const s = live.find((l) => l.id === e.stringId);
        if (!s) break;
        audio.pluck(s.id, s.freq, e.amp, e.t, pan(e.at.x));
        renderer.pluck(s.id, e.t, e.amp, e.at, now);
        plucks++;
        lastPluck = { note: s.note, freq: s.freq, amp: e.amp };
        soundedAt.set(s.id, performance.now());
        if (!plucked) {
          plucked = true;
          hint("Así suena · tendé otra", 3500);
        }
        break;
      }
      case "commit": {
        const s = strings.add(e.a, e.b, renderer.width, renderer.height);
        if (!s) {
          hint(`Máximo ${MAX_STRINGS} cuerdas · deshacé una`, 3000);
          break;
        }
        refreshStrings();
        // Se escucha la nota de la cuerda recién tendida.
        const created = live.find((l) => l.id === s.id);
        if (created) {
          audio.pluck(created.id, created.freq, 0.35, 0.3, pan((created.a.x + created.b.x) / 2));
          renderer.pluck(created.id, 0.3, 0.35, { x: (created.a.x + created.b.x) / 2, y: (created.a.y + created.b.y) / 2 }, now);
        }
        refreshHint();
        break;
      }
      case "ui-down":
        handPress(e.pointerId, e.at, true);
        break;
      case "ui-move":
        handPress(e.pointerId, e.at, false);
        break;
      case "ui-up":
        handRelease(e.pointerId, e.at);
        break;
    }
  }
}

/* ───────────── UI operable con la mano ───────────── */

function handTarget(p: Vec2): HTMLElement | null {
  const el = document.elementFromPoint(p.x, p.y);
  return (el?.closest("[data-hand]") as HTMLElement | null) ?? null;
}

const pressed = new Map<string, HTMLElement>();

function handPress(pointerId: string, at: Vec2, first: boolean): void {
  const target = first ? handTarget(at) : pressed.get(pointerId);
  if (!target) return;
  const range = target instanceof HTMLInputElement ? target : target.querySelector<HTMLInputElement>("input[type=range]");
  if (range) {
    const r = range.getBoundingClientRect();
    const k = Math.min(1, Math.max(0, (at.x - r.left) / r.width));
    range.value = String(Number(range.min) + k * (Number(range.max) - Number(range.min)));
    range.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (first) {
    pressed.set(pointerId, target);
    target.classList.add("hand-press");
  }
}

function handRelease(pointerId: string, at: Vec2): void {
  const target = pressed.get(pointerId);
  pressed.delete(pointerId);
  if (!target) return;
  target.classList.remove("hand-press");
  const isRange = target.querySelector("input[type=range]") || target instanceof HTMLInputElement;
  if (!isRange && handTarget(at) === target) target.click();
}

let hovered: HTMLElement[] = [];
function updateHandHover(): void {
  const next: HTMLElement[] = [];
  for (const h of hands) {
    if (h.stale) continue;
    const t = handTarget(h.pinching ? h.pinchPoint : h.tip);
    if (t) next.push(t);
  }
  for (const el of hovered) if (!next.includes(el)) el.classList.remove("hand-hover");
  for (const el of next) el.classList.add("hand-hover");
  hovered = next;
}

/* ───────────── Panel de datos ───────────── */

const TUNING_LABEL: Record<TuningMode, string> = { guitar: "guitarra", length: "por largo" };

function collectReadout(): ReadoutGroup[] {
  const groups: ReadoutGroup[] = [];
  const t = performance.now();

  if (cameraOn) {
    const settings = camera.stream?.getVideoTracks()[0]?.getSettings();
    const fps = settings?.frameRate ? ` · ${Math.round(settings.frameRate)} fps` : "";
    groups.push({
      title: "Cámara",
      rows: [
        { label: "Dispositivo", value: camera.current?.label || "—" },
        { label: "Señal", value: `${video.videoWidth}×${video.videoHeight}${fps}` },
      ],
    });
    groups.push({
      title: "Detección",
      aside: detector.delegate,
      rows: [
        { label: "Manos", value: `${detectFps} fps · ${inferMs.toFixed(1)} ms` },
        face.ready
          ? { label: "Rostro", value: `${faceFps} fps · ${faceMs.toFixed(1)} ms` }
          : { label: "Rostro", value: retouch ? "cargando" : "sin WebGL2", tone: "muted" as const },
      ],
    });
    const faceSeen = performance.now() - face.seenAt < 250;
    groups.push({
      title: "Rostro",
      aside: faceSeen ? "detectado" : "sin rostro",
      asideTone: faceSeen ? "active" : "muted",
      rows: [
        { label: "Ancho", value: faceSeen ? `${Math.round(face.width)} px` : "—", tone: faceSeen ? undefined : "muted" },
        { label: "Retoque", value: `${Math.round(faceAmount * 100)} %`, tone: faceAmount > 0.01 ? undefined : "muted" },
      ],
    });
    // Una columna por mano, ordenadas como se ven en pantalla.
    const shown = [...hands].sort((a, b) => a.tip.x - b.tip.x);
    const seen = hands.filter((h) => !h.stale).length;
    groups.push({
      title: "Manos",
      aside: `${seen} de 2`,
      asideTone: seen ? undefined : "muted",
      rows: shown.length ? [] : [{ label: "Señal", value: "sin manos", tone: "muted" }],
      table: {
        columns: shown.map((h) => ({ value: handSide(h.handedness) })),
        rows: [
          {
            label: "Estado",
            cells: shown.map((h) =>
              h.stale
                ? { value: "perdida", tone: "muted" as const }
                : h.pinching
                  ? { value: "pellizco", tone: "active" as const }
                  : { value: "abierta" },
            ),
          },
          { label: "Índice", cells: shown.map((h) => ({ value: fmtPoint(h.tip.x, h.tip.y) })) },
          { label: "Relación", cells: shown.map((h) => ({ value: h.pinchRatio.toFixed(2) })) },
          { label: "Cierre", cells: shown.map((h) => ({ value: `${Math.round(h.pinchAmount * 100)} %` })) },
          { label: "Acción", cells: shown.map((h) => ({ value: modeLabel(controller.debugMode(`hand-${h.id}`)) })) },
        ],
      },
    });
  } else {
    groups.push({
      title: "Entrada",
      aside: "mouse",
      rows: [
        { label: "Cursor", value: mouse ? `${fmtPoint(mouse.x, mouse.y)} px` : "fuera", tone: mouse ? undefined : "muted" },
        { label: "Acción", value: modeLabel(controller.debugMode("mouse")) },
      ],
    });
  }

  const draft = controller.drafts[0];
  const length = draft ? dist(draft.a, draft.b) : 0;
  groups.push({
    title: "Cuerdas",
    aside: `${strings.count}/${MAX_STRINGS} · ${TUNING_LABEL[strings.tuning]}`,
    rows: [
      ...(draft
        ? [{
            label: "Tendiendo",
            value: `${Math.round(length)} px · ${strings.previewNote(length, renderer.width, renderer.height)}`,
            tone: "active" as const,
          }]
        : []),
      {
        label: "Último toque",
        value: lastPluck ? `${lastPluck.note} ${fmtHz(lastPluck.freq)} Hz · ${Math.round(lastPluck.amp * 100)} %` : "—",
        tone: lastPluck ? undefined : "muted",
      },
      { label: "Toques", value: String(plucks) },
    ],
    notes: live.map((s) => ({ note: s.note, freq: s.freq, sounding: t - (soundedAt.get(s.id) ?? -1e9) < 700 })),
  });

  groups.push({
    title: "Audio",
    aside: audio.ctx.state === "running" ? "activo" : "en pausa",
    asideTone: audio.ctx.state === "running" ? undefined : "muted",
    rows: [
      { label: "Salida", value: `${(audio.ctx.sampleRate / 1000).toFixed(1)} kHz · ${audio.latencyMs} ms` },
      { label: "Volumen", value: `${Math.round(Number(volume.value) * 100)} %` },
    ],
  });
  return groups;
}

let readoutAt = 0;
function updateReadout(now: number, force = false): void {
  if (!running || readoutEl.hidden) return;
  // 10 lecturas por segundo: legible, sin parpadeo de cifras.
  if (!force && now - readoutAt < 100) return;
  readoutAt = now;
  renderReadout(readoutEl, collectReadout());
}

/** Si una sola mano pellizca, recordar que la cuerda se arma con las dos. */
let oneHandHint = false;
function guideOneHand(): void {
  const holding = hands.filter((h) => h.pinching && !h.stale && !pressed.has(`hand-${h.id}`)).length;
  const show = holding === 1 && controller.drafts.length === 0;
  if (show && !oneHandHint) hint("Ahora pellizcá con la otra mano");
  if (!show && oneHandHint) refreshHint();
  oneHandHint = show;
}

/* ───────────── Bucles ───────────── */

let frames = 0;
let fpsT0 = performance.now();

function onVideoFrame(now: number): void {
  if (!cameraOn) return;
  if (video.readyState >= 2) {
    const t0 = performance.now();
    const result = detector.detect(video, now);
    const took = performance.now() - t0;
    inferMs = inferMs ? inferMs * 0.9 + took * 0.1 : took;
    if (result) {
      const raw: RawHand[] = result.landmarks.map((lm, i) => ({
        landmarks: lm,
        world: result.worldLandmarks?.[i],
        handedness: result.handedness?.[i]?.[0]?.categoryName,
      }));
      hands = tracker.update(raw, now, toScreen);
      const pointers: Pointer[] = hands.map((h) => ({
        id: `hand-${h.id}`,
        kind: "hand",
        tip: h.tip,
        pinch: h.pinchPoint,
        pinching: h.pinching,
        stale: h.stale,
      }));
      handle(controller.step("hand", pointers, live, now), now);
      updateHandHover();
      guideOneHand();
    }
    if (retouch && face.ready && !retouchFailed) {
      try {
        // El rostro se mueve poco entre cuadros: se detecta uno sí y otro no.
        if ((faceTick++ & 1) === 0) {
          const f0 = performance.now();
          face.detect(video, now);
          const ft = performance.now() - f0;
          faceMs = faceMs ? faceMs * 0.9 + ft * 0.1 : ft;
          faceFrames++;
        }
        // El retoque entra y sale en ~200 ms para que no salte al ganar o perder la cara.
        const dt = Math.min(100, now - retouchAt);
        retouchAt = now;
        const target = now - face.seenAt < 250 ? 1 : 0;
        faceAmount += (target - faceAmount) * Math.min(1, dt / 180);
        retouch.draw(video, face, faceAmount, face.width);
      } catch (err) {
        // Un fallo del retoque no puede cortar el seguimiento de manos: se apaga y queda la cámara.
        console.error(err);
        retouchFailed = true;
        faceAmount = 0;
        faceCanvas.style.display = "none";
      }
    }
    frames++;
    if (now - fpsT0 > 1000) {
      detectFps = Math.round((frames * 1000) / (now - fpsT0));
      faceFps = Math.round((faceFrames * 1000) / (now - fpsT0));
      frames = 0;
      faceFrames = 0;
      fpsT0 = now;
      const live = hands.filter((h) => !h.stale).length;
      setStatus(
        live ? "live" : "search",
        `${live ? `${live} ${live === 1 ? "mano" : "manos"}` : "Buscando manos"} · ${detectFps} fps · ${detector.delegate}`,
      );
    }
  }
  scheduleVideoFrame();
}

function scheduleVideoFrame(): void {
  if ("requestVideoFrameCallback" in video) {
    video.requestVideoFrameCallback((now) => onVideoFrame(now));
  } else {
    requestAnimationFrame((now) => onVideoFrame(now));
  }
}

function render(now: number): void {
  renderer.draw(
    {
      strings: live,
      hands,
      drafts: controller.drafts,
      previewNote: (length) => strings.previewNote(length, renderer.width, renderer.height),
      mouse,
    },
    now,
  );
  updateReadout(now);
  requestAnimationFrame(render);
}

/* ───────────── Arranque ───────────── */

function friendlyError(err: unknown): string {
  const name = (err as { name?: string })?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "El navegador no tiene permiso para usar la cámara. Habilitalo desde el ícono de la barra de direcciones (en macOS, también en Ajustes del Sistema › Privacidad y seguridad › Cámara) y volvé a intentar.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No se encontró ninguna cámara.";
  if (name === "NotReadableError") return "Otra aplicación está usando la cámara. Cerrala y volvé a intentar.";
  return "No se pudo iniciar la cámara o el modelo de manos. Revisá la conexión y volvé a intentar.";
}

function enterStage(): void {
  running = true;
  intro.classList.add("gone");
  for (const el of document.querySelectorAll(".top, .bar")) el.removeAttribute("inert");
  btnStart.blur();
  readoutEl.hidden = false;
  refreshStrings();
  refreshHint();
}

async function startWithCamera(): Promise<void> {
  btnStart.disabled = true;
  btnStart.textContent = "Preparando…";
  introError.hidden = true;
  try {
    setStatus("search", "Cargando sonido");
    await audio.start();
    audio.setVolume(Number(volume.value));
    setStatus("search", "Abriendo cámara");
    const cam = await camera.open();
    btnCamera.title = cam.label;
    setStatus("search", "Cargando modelo de manos");
    try {
      await (detectorReady ??= detector.load());
    } catch {
      detectorReady = detector.load();
      await detectorReady;
    }
    cameraOn = true;
    setStatus("search", `Buscando manos · ${detector.delegate}`);
    enterStage();
    scheduleVideoFrame();
  } catch (err) {
    console.error(err);
    camera.stop();
    introError.textContent = friendlyError(err);
    introError.hidden = false;
    setStatus("error", "Sin cámara");
    btnStart.disabled = false;
    btnStart.textContent = "Reintentar";
  }
}

async function startWithMouse(): Promise<void> {
  await audio.start();
  audio.setVolume(Number(volume.value));
  setStatus("off", "Modo mouse");
  video.classList.add("hidden");
  faceCanvas.classList.add("hidden");
  btnVideo.setAttribute("aria-pressed", "false");
  enterStage();
}

btnStart.addEventListener("click", () => void startWithCamera());
btnMouse.addEventListener("click", () => void startWithMouse());

/* ───────────── Controles ───────────── */

function undo(): void {
  const s = strings.pop();
  if (!s) return;
  audio.send({ type: "remove", id: s.id });
  controller.forget(s.id);
  renderer.forget(s.id);
  refreshStrings();
  refreshHint();
}

function clearAll(): void {
  for (const s of strings.stored) {
    controller.forget(s.id);
    renderer.forget(s.id);
  }
  strings.clear();
  audio.send({ type: "clear" });
  refreshStrings();
  refreshHint();
}

btnUndo.addEventListener("click", undo);
btnClear.addEventListener("click", clearAll);
volume.addEventListener("input", () => audio.setVolume(Number(volume.value)));
const paintVolume = () => volume.style.setProperty("--fill", `${Number(volume.value) * 100}%`);
volume.addEventListener("input", paintVolume);
paintVolume();
btnVideo.addEventListener("click", () => {
  const hidden = video.classList.toggle("hidden");
  faceCanvas.classList.toggle("hidden", hidden);
  btnVideo.setAttribute("aria-pressed", String(!hidden));
});
btnCamera.addEventListener("click", async () => {
  if (!cameraOn) return;
  try {
    const cam = await camera.next();
    if (cam) hint(cam.label, 1800);
  } catch (err) {
    console.error(err);
    hint("No se pudo cambiar de cámara", 4000);
  }
});
for (const b of tuningButtons) {
  b.addEventListener("click", () => {
    strings.tuning = b.dataset.tuning as TuningMode;
    strings.save();
    refreshStrings();
    hint(
      strings.tuning === "guitar" ? "Guitarra · Mi La Re Sol Si Mi" : "Por largo · más corta, más aguda",
      3000,
    );
  });
}

window.addEventListener("keydown", (e) => {
  if (!running) return;
  const key = e.key.toLowerCase();
  if ((key === "z" && !e.shiftKey) || key === "backspace") {
    e.preventDefault();
    undo();
  } else if (key === "v") {
    btnVideo.click();
  } else if (key === "d") {
    readoutEl.hidden = !readoutEl.hidden;
    updateReadout(performance.now(), true);
  }
});

/* ───────────── Mouse / trackpad ───────────── */

function mouseStep(e: PointerEvent | null): void {
  if (!running) return;
  const now = e ? e.timeStamp : performance.now();
  if (!e) {
    mouse = null;
    handle(controller.step("mouse", [], live, now), now);
    return;
  }
  const r = canvas.getBoundingClientRect();
  mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
  const pointer: Pointer = {
    id: "mouse",
    kind: "mouse",
    tip: mouse,
    pinch: mouse,
    pinching: (e.buttons & 1) === 1,
  };
  handle(controller.step("mouse", [pointer], live, now), now);
}

canvas.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  mouseStep(e);
});
canvas.addEventListener("pointermove", (e) => {
  // Eventos fusionados: no perder cruces rápidos.
  const list = e.getCoalescedEvents?.() ?? [e];
  for (const ev of list.length ? list : [e]) mouseStep(ev);
});
canvas.addEventListener("pointerup", (e) => mouseStep(e));
canvas.addEventListener("pointerleave", () => mouseStep(null));
canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const p = { x: e.offsetX, y: e.offsetY };
  const hit = live.find((s) => segmentDistance(p, s.a, s.b) < 14);
  if (hit) {
    strings.remove(hit.id);
    audio.send({ type: "remove", id: hit.id });
    controller.forget(hit.id);
    renderer.forget(hit.id);
    refreshStrings();
    refreshHint();
  }
});

window.addEventListener("resize", () => {
  renderer.resize();
  refreshStrings();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && running) void audio.ctx.resume();
});

if (!MOBILE) {
  refreshStrings();
  requestAnimationFrame(render);
}
