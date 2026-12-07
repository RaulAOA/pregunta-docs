// Lectura de archivos: PDF (pdf.js, página a página), Markdown (por secciones) y texto plano.
import { markdownSections, normalizeWhitespace } from "./chunk.js";

const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build";
let pdfjs = null;

async function loadPdfJs() {
  if (!pdfjs) {
    pdfjs = await import(`${PDFJS}/pdf.min.mjs`);
    pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.mjs`;
  }
  return pdfjs;
}

async function readPdf(buffer) {
  const lib = await loadPdfJs();
  const task = lib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await task.promise;
  const parts = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const text = content.items.map((it) => (it.str ?? "") + (it.hasEOL ? "\n" : " ")).join("");
    const clean = normalizeWhitespace(text);
    if (clean) parts.push({ page: n, text: clean });
  }
  await task.destroy(); // en pdf.js 6 se libera la tarea de carga, no el documento
  if (!parts.length) throw new Error("el PDF no tiene texto seleccionable (¿es un escaneo?)");
  return { parts, pages: pdf.numPages };
}

/** Devuelve {name, kind, pages, parts:[{page?, section?, text}]} listo para trocear. */
export async function readFile(file) {
  const name = file.name;
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf") || file.type === "application/pdf") {
    const { parts, pages } = await readPdf(await file.arrayBuffer());
    return { name, kind: "pdf", pages, parts };
  }
  const text = await file.text();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
    return { name, kind: "md", pages: null, parts: markdownSections(text) };
  }
  if (lower.endsWith(".txt") || file.type.startsWith("text/")) {
    return { name, kind: "txt", pages: null, parts: [{ section: null, text: normalizeWhitespace(text) }] };
  }
  throw new Error("formato no admitido: usa PDF, TXT o Markdown");
}
