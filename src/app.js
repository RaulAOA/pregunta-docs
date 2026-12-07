// Interfaz: biblioteca, indexación, búsqueda híbrida y respuesta con citas.
import { chunkParts, locationLabel, splitSentences } from "./chunk.js";
import { readFile } from "./ingest.js";
import { BM25, dot, highlight, hybridSearch, lexicalScore, rankSentences, tokenize } from "./search.js";
import { clearLibrary, deleteDocument, loadLibrary, saveDocument } from "./store.js";

const $ = (id) => document.getElementById(id);
const BATCH = 16;
const TOP_K = 5;

const SAMPLES = [
  "ejemplos/voz-a-texto-guia.pdf",
  "ejemplos/luz-al-dia.md",
  "ejemplos/formularios-iu.md",
];
const SAMPLE_QUESTIONS = [
  "¿Dónde se guardan las respuestas de los formularios?",
  "¿Qué formatos de subtítulos se pueden exportar?",
  "¿Qué tipos de pregunta admiten los formularios?",
  "¿Cuánto tarda el modelo tiny en transcribir el audio de ejemplo?",
];

const state = { docs: [], chunks: [], bm25: null, busy: false };

/* ---------- worker ---------- */

const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const pending = new Map();
let nextId = 0;
const downloads = new Map();

worker.addEventListener("message", ({ data }) => {
  const p = pending.get(data.id);
  switch (data.type) {
    case "download": {
      const prev = downloads.get(data.file) ?? { loaded: 0, total: 0 };
      downloads.set(data.file, { total: data.total || prev.total, loaded: data.status === "done" ? (data.total || prev.total) : data.loaded });
      showDownload();
      break;
    }
    case "vectors": p?.resolve(data.vectors); pending.delete(data.id); break;
    case "error": p?.reject(new Error(data.message)); pending.delete(data.id); break;
  }
});

function call(message, transfer = []) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...message, id }, transfer);
  });
}

const embed = (texts, kind) => call({ type: "embed", texts, kind });

function showDownload() {
  const files = [...downloads.values()];
  const loaded = files.reduce((s, f) => s + f.loaded, 0);
  const total = files.reduce((s, f) => s + f.total, 0);
  if (total > 2e6 && loaded < total) {
    setProgress(`Descargando el modelo de búsqueda (solo la primera vez): ${(loaded / 1e6).toFixed(0)} / ${(total / 1e6).toFixed(0)} MB`, loaded / total);
  }
}

/* ---------- utilidades de interfaz ---------- */

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v != null) node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c instanceof Node ? c : String(c));
  return node;
}

function setProgress(text, fraction = 0) {
  $("progress").hidden = !text;
  if (!text) return;
  $("progress-text").textContent = text;
  $("bar").style.width = `${Math.round(fraction * 100)}%`;
}

function warn(message) {
  $("warn").hidden = !message;
  $("warn").textContent = message ?? "";
}

/* ---------- biblioteca ---------- */

async function refreshLibrary() {
  const { docs, chunks } = await loadLibrary();
  state.docs = docs;
  state.chunks = chunks.map((c) => ({ ...c, tokens: tokenize(`${c.section ?? ""} ${c.text}`) }));
  state.bm25 = new BM25(state.chunks.map((c) => c.tokens));
  renderLibrary();
}

function renderLibrary() {
  $("docs").replaceChildren(
    ...state.docs.map((d) =>
      el("li", { class: "doc" },
        el("span", { class: "kind" }, d.kind),
        el("span", { class: "name" }, d.name, el("span", { class: "meta" }, `${d.pages ? `${d.pages} págs. · ` : ""}${d.chunkCount} fragmentos`)),
        el("button", { type: "button", title: `Quitar ${d.name}`, "aria-label": `Quitar ${d.name}`, onclick: async () => { await deleteDocument(d.id); await refreshLibrary(); } }, "×"),
      ),
    ),
  );
  const has = state.docs.length > 0;
  $("empty").hidden = has;
  $("clear").hidden = !has;
  $("go").disabled = !has || state.busy;
  const sampleNames = SAMPLES.map((s) => s.split("/").pop());
  $("examples").hidden = !state.docs.some((d) => sampleNames.includes(d.name));
}

async function addFiles(files) {
  if (state.busy) return;
  state.busy = true;
  warn("");
  renderLibrary();
  try {
    for (const file of files) {
      if (state.docs.some((d) => d.name === file.name)) continue; // ya está en la biblioteca
      setProgress(`Leyendo ${file.name}…`, 0);
      let doc;
      try {
        doc = await readFile(file);
      } catch (err) {
        warn(`No se pudo leer ${file.name}: ${err.message}`);
        continue;
      }
      const chunks = chunkParts(doc.parts);
      for (let i = 0; i < chunks.length; i += BATCH) {
        setProgress(`Indexando ${file.name}: ${Math.min(i + BATCH, chunks.length)} de ${chunks.length} fragmentos`, i / chunks.length);
        const batch = chunks.slice(i, i + BATCH);
        const vectors = await embed(batch.map((c) => (c.section ? `${c.section}. ${c.text}` : c.text)), "passage");
        batch.forEach((c, j) => (c.vector = vectors[j]));
      }
      await saveDocument(
        { id: crypto.randomUUID(), name: doc.name, kind: doc.kind, pages: doc.pages, chunkCount: chunks.length, addedAt: Date.now() },
        chunks,
      );
      await refreshLibrary();
    }
  } catch (err) {
    warn(`Algo ha fallado al indexar: ${err.message}`);
  } finally {
    state.busy = false;
    setProgress(null);
    renderLibrary();
  }
}

async function loadSamples() {
  const files = await Promise.all(
    SAMPLES.map(async (path) => {
      const res = await fetch(new URL(`../${path}`, import.meta.url));
      const blob = await res.blob();
      return new File([blob], path.split("/").pop(), { type: blob.type });
    }),
  );
  await addFiles(files);
}

/* ---------- preguntas ---------- */

function renderSources(results, queryTokens) {
  $("sources").replaceChildren(
    ...results.map((r, i) => {
      const c = state.chunks[r.index];
      const doc = state.docs.find((d) => d.id === c.docId);
      const marked = highlight(c.text, queryTokens).map((part) => (part.hit ? el("mark", {}, part.text) : part.text));
      return el("li", { class: "source", id: `fuente-${i + 1}` },
        el("header", {},
          el("span", { class: "num" }, `[${i + 1}]`),
          el("span", { class: "from" }, doc?.name ?? "documento"),
          el("span", { class: "loc" }, locationLabel(c)),
          el("span", { class: "scores", title: "Similitud semántica · puntuación por palabras (BM25)" }, `similitud ${(r.semantic * 100).toFixed(0)} % · palabras ${r.keyword.toFixed(1)}`),
        ),
        el("p", {}, marked),
      );
    }),
  );
  $("sources-box").hidden = false;
}

function citeButton(n) {
  return el("button", { type: "button", class: "cite", title: `Ver el fragmento ${n}`, onclick: () => {
    const target = $(`fuente-${n}`);
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
    target?.classList.add("flash");
    setTimeout(() => target?.classList.remove("flash"), 1200);
  } }, String(n));
}

/** Frase que responde: se compara por significado cada frase de los mejores fragmentos con la pregunta. */
async function extractiveAnswer(results, queryTokens, queryVector) {
  const idf = (t) => state.bm25.idf(t);
  const candidates = [];
  results.forEach((r, rank) => {
    for (const sentence of splitSentences(state.chunks[r.index].text)) {
      if (tokenize(sentence).length < 3 || candidates.length >= 60) continue;
      candidates.push({ sentence, rank, n: rank + 1, lexical: lexicalScore(sentence, queryTokens, idf) });
    }
  });
  if (!candidates.length) return { sentence: state.chunks[results[0].index].text, n: 1 };
  const vectors = [];
  for (let i = 0; i < candidates.length; i += BATCH) {
    vectors.push(...(await embed(candidates.slice(i, i + BATCH).map((c) => c.sentence), "passage")));
  }
  candidates.forEach((c, i) => (c.semantic = dot(queryVector, vectors[i])));
  return rankSentences(candidates)[0];
}

async function ask(question) {
  question = question.trim();
  if (!question || !state.chunks.length || state.busy) return;
  state.busy = true;
  $("go").disabled = true;
  warn("");
  $("how").hidden = true;
  const started = performance.now();
  try {
    const queryTokens = tokenize(question);
    const [queryVector] = await embed([question], "query");
    const results = hybridSearch({ queryVector, queryTokens, vectors: state.chunks.map((c) => c.vector), bm25: state.bm25, k: TOP_K });
    renderSources(results, queryTokens);

    const answer = $("answer");
    const text = $("answer-text");
    answer.hidden = false;
    const weak = results[0].keyword === 0 && results[0].semantic < 0.8;

    if (weak) {
      $("answer-label").textContent = "Sin respuesta en tus documentos";
      text.replaceChildren("No encuentro nada relacionado con esta pregunta en tus documentos.");
      $("answer-meta").textContent = "Abajo tienes los fragmentos más parecidos, por si acaso, pero ninguno coincide con lo que preguntas.";
    } else {
      const best = await extractiveAnswer(results, queryTokens, queryVector);
      $("answer-label").textContent = "Frase más relevante";
      text.replaceChildren(`«${best.sentence}»`, citeButton(best.n));
      $("answer-meta").textContent = `Encontrada en ${((performance.now() - started) / 1000).toFixed(1)} s entre ${state.chunks.length} fragmentos. Debajo tienes el contexto completo de cada fragmento.`;
    }
    document.body.dataset.status = "answered";
  } catch (err) {
    warn(`Algo ha fallado: ${err.message}`);
    document.body.dataset.status = "error";
  } finally {
    state.busy = false;
    $("go").disabled = !state.docs.length;
    setProgress(null);
  }
}

/* ---------- arranque ---------- */

async function init() {
  $("examples").replaceChildren(
    ...SAMPLE_QUESTIONS.map((q) => el("button", { type: "button", class: "chip", onclick: () => { $("q").value = q; ask(q); } }, q)),
  );
  $("file").addEventListener("change", (e) => addFiles([...e.target.files]));
  const drop = $("drop");
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); addFiles([...e.dataTransfer.files]); });
  $("samples").addEventListener("click", loadSamples);
  $("clear").addEventListener("click", async () => { await clearLibrary(); await refreshLibrary(); });
  $("form").addEventListener("submit", (e) => { e.preventDefault(); ask($("q").value); });

  try {
    await refreshLibrary();
  } catch {
    warn("Tu navegador no permite guardar la biblioteca (¿modo privado?). Funcionará, pero se perderá al recargar.");
  }
  document.body.dataset.status = "ready";

  // ?demo=1 carga los ejemplos y hace la primera pregunta de ejemplo (?demo=1&p=2 hace la tercera)
  const params = new URLSearchParams(location.search);
  if (params.get("demo")) {
    await loadSamples();
    $("q").value = SAMPLE_QUESTIONS[Number(params.get("p") ?? 0)] ?? SAMPLE_QUESTIONS[0];
    await ask($("q").value);
  }
}

init();
