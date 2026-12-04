// Copia el runtime WASM de MediaPipe y obtiene el modelo de manos.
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
const modelDst = join(root, "public/models/hand_landmarker.task");
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task";

async function size(path) {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

await mkdir(wasmDst, { recursive: true });
await cp(wasmSrc, wasmDst, { recursive: true });

if ((await size(modelDst)) < 1_000_000) {
  await mkdir(dirname(modelDst), { recursive: true });
  const cached = join(homedir(), ".cache/alvision/hand_landmarker.task");
  if ((await size(cached)) > 1_000_000) {
    await copyFile(cached, modelDst);
    console.log("[assets] modelo copiado desde la caché local");
  } else {
    console.log("[assets] descargando modelo de manos…");
    const res = await fetch(MODEL_URL);
    if (!res.ok || !res.body) throw new Error(`No se pudo descargar el modelo (${res.status})`);
    const part = `${modelDst}.part`;
    await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
    await rename(part, modelDst);
  }
}
console.log("[assets] listo");
