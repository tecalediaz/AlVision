// Copia el runtime WASM de MediaPipe y obtiene los modelos de manos y de rostro.
// Todo se sirve desde el propio sitio: nada depende de un CDN en tiempo de ejecución.
import { cp, mkdir, stat, copyFile, rename } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wasmSrc = join(root, "node_modules/@mediapipe/tasks-vision/wasm");
const wasmDst = join(root, "public/mediapipe/wasm");
const MODELS = [
  {
    file: "hand_landmarker.task",
    label: "manos",
    url: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task",
  },
  {
    file: "face_landmarker.task",
    label: "rostro",
    url: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task",
  },
];

async function size(path) {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

await mkdir(wasmDst, { recursive: true });
await cp(wasmSrc, wasmDst, { recursive: true });

for (const model of MODELS) {
  const dst = join(root, "public/models", model.file);
  if ((await size(dst)) >= 1_000_000) continue;
  await mkdir(dirname(dst), { recursive: true });
  const cached = join(homedir(), ".cache/alvision", model.file);
  if ((await size(cached)) > 1_000_000) {
    await copyFile(cached, dst);
    console.log(`[assets] modelo de ${model.label} copiado desde la caché local`);
  } else {
    console.log(`[assets] descargando modelo de ${model.label}…`);
    const res = await fetch(model.url);
    if (!res.ok || !res.body) throw new Error(`No se pudo descargar el modelo de ${model.label} (${res.status})`);
    const part = `${dst}.part`;
    await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
    await rename(part, dst);
  }
}
console.log("[assets] listo");
