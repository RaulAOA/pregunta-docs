// Web Worker con el modelo de embeddings: convierte preguntas y fragmentos en vectores sin bloquear la interfaz.
import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";

env.allowLocalModels = false;

const EMBEDDER = "Xenova/multilingual-e5-small";
let embedder = null;

function progress(p) {
  if (["initiate", "progress", "done"].includes(p.status)) {
    self.postMessage({ type: "download", file: p.file, loaded: p.loaded ?? 0, total: p.total ?? 0, status: p.status });
  }
}

async function getEmbedder() {
  // Modelo cuantizado a 8 bits (118 MB, más 17 MB de tokenizador) en la CPU: para bibliotecas personales va sobrado,
  // y en GPU haría falta la versión completa (unos 470 MB).
  embedder ??= await pipeline("feature-extraction", EMBEDDER, { device: "wasm", dtype: "q8", progress_callback: progress });
  return embedder;
}

async function embed(texts, kind) {
  const model = await getEmbedder();
  // El modelo e5 espera el prefijo «query: » en preguntas y «passage: » en fragmentos.
  const prefixed = texts.map((t) => `${kind === "query" ? "query" : "passage"}: ${t}`);
  const out = await model(prefixed, { pooling: "mean", normalize: true });
  const [n, dim] = out.dims;
  const flat = out.data instanceof Float32Array ? out.data : Float32Array.from(out.data);
  return Array.from({ length: n }, (_, i) => flat.slice(i * dim, (i + 1) * dim));
}

self.addEventListener("message", async ({ data }) => {
  try {
    if (data.type === "embed") {
      const vectors = await embed(data.texts, data.kind);
      self.postMessage({ type: "vectors", id: data.id, vectors }, vectors.map((v) => v.buffer));
    }
  } catch (err) {
    self.postMessage({ type: "error", id: data.id, message: err?.message ?? String(err) });
  }
});
