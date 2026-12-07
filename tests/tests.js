// Tests de la lógica pura (troceado y búsqueda). Node: tests/run-node.mjs · navegador: tests/run.html
import { chunkParts, locationLabel, markdownSections, normalizeWhitespace, splitSentences, stripMarkdown } from "../src/chunk.js";
import { BM25, bestSentence, dot, fold, highlight, hybridSearch, lexicalScore, rankSentences, tokenize } from "../src/search.js";

export const tests = [];
const test = (name, fn) => tests.push({ name, fn });
function eq(actual, expected, label = "") {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label} esperado ${e}, obtenido ${a}`);
}
function ok(cond, label) { if (!cond) throw new Error(label); }

// ---------- troceado ----------

test("normalizeWhitespace une palabras partidas y quita espacios", () => {
  eq(normalizeWhitespace("infor-\nmación   del\n\n\n\nPDF"), "información del\n\nPDF");
  eq(normalizeWhitespace("Exporta a .txt , subtítulos .srt"), "Exporta a .txt, subtítulos .srt");
});

test("splitSentences respeta decimales y abreviaturas", () => {
  eq(splitSentences("Cuesta 3,5 €. Lo dice el art. 14 del texto. ¿Seguro? Sí."), ["Cuesta 3,5 €.", "Lo dice el art. 14 del texto.", "¿Seguro?", "Sí."]);
});

test("stripMarkdown limpia enlaces, negritas y tablas", () => {
  eq(stripMarkdown("**Web:** [demo](https://x.y) y `código`"), "Web: demo y código");
  eq(stripMarkdown("| a | b |"), "a · b");
  eq(stripMarkdown("|---|---|"), "");
});

test("markdownSections agrupa el texto bajo cada título", () => {
  const s = markdownSections("# Título\nIntro.\n## Uso\nPaso uno.\nPaso dos.");
  eq(s.map((x) => x.section), ["Título", "Uso"]);
  ok(s[1].text.includes("Paso dos"), "falta texto en la sección");
});

test("markdownSections separa viñetas y une párrafos ajustados", () => {
  const md = "## Qué hace\nUn párrafo largo que\ncontinúa en otra línea.\n\n- **Primera** viñeta sin punto\n- Segunda viñeta\n\n| a | b |\n|---|---|\n| 1 | 2 |";
  const sentences = splitSentences(markdownSections(md)[0].text);
  eq(sentences, ["Un párrafo largo que continúa en otra línea.", "• Primera viñeta sin punto", "• Segunda viñeta", "a · b", "1 · 2"]);
});

test("splitSentences une los saltos de línea de un PDF", () => {
  eq(splitSentences("El modelo tarda\n7 segundos. Va rápido."), ["El modelo tarda 7 segundos.", "Va rápido."]);
});

test("chunkParts respeta el tamaño, no mezcla páginas y solapa una frase", () => {
  const sentence = (i) => `Esta es la frase número ${i} del documento de prueba.`;
  const pageText = Array.from({ length: 40 }, (_, i) => sentence(i)).join(" ");
  const chunks = chunkParts([{ page: 1, text: pageText }, { page: 2, text: "Otra página corta." }], { size: 300 });
  ok(chunks.every((c) => c.text.length <= 360), "algún fragmento es demasiado largo");
  ok(chunks.filter((c) => c.page === 2).length === 1, "la página 2 debería ser un fragmento");
  const [a, b] = chunks;
  const lastOfA = splitSentences(a.text).pop();
  ok(b.text.startsWith(lastOfA), "no hay solape entre fragmentos consecutivos");
  eq(chunks.map((c) => c.index), chunks.map((_, i) => i));
});

test("locationLabel cita página o sección", () => {
  eq(locationLabel({ page: 3 }), "pág. 3");
  eq(locationLabel({ page: null, section: "Uso" }), "§ Uso");
});

// ---------- búsqueda ----------

test("tokenize quita tildes, palabras vacías y plurales simples", () => {
  eq(tokenize("¿Cuáles son las mejores horas para la lavadora?"), ["mejor", "hora", "lavado"]);
  eq(tokenize("agregar agrega actualizan actualiza"), ["agrega", "agrega", "actual", "actual"]);
  eq(fold("Ñandú ÁRBOL"), "ñandu arbol");
  ok(tokenize("año")[0] !== tokenize("ano")[0], "«año» y «ano» no deben confundirse");
});

test("BM25 puntúa más el documento que contiene el término raro", () => {
  const bm = new BM25([tokenize("el precio de la luz sube"), tokenize("la base de datos DuckDB agrega"), tokenize("el precio baja")]);
  const q = tokenize("duckdb");
  ok(bm.score(q, 1) > 0 && bm.score(q, 0) === 0, "DuckDB debería puntuar solo en el documento 1");
  ok(bm.idf("duckdb") > bm.idf("precio"), "un término raro debe pesar más");
});

test("hybridSearch combina semántica y palabras clave", () => {
  const vectors = [[1, 0], [0.9, 0.1], [0, 1]].map((v) => { const n = Math.hypot(...v); return v.map((x) => x / n); });
  const docs = [tokenize("manzanas rojas"), tokenize("fruta del huerto"), tokenize("coches eléctricos")];
  const bm25 = new BM25(docs);
  const r = hybridSearch({ queryVector: [1, 0], queryTokens: tokenize("manzanas"), vectors, bm25, k: 3 });
  eq(r[0].index, 0, "primero debe ir el que coincide en ambas");
  eq(r[2].index, 2, "el no relacionado va el último");
  ok(r[0].semantic > r[2].semantic, "orden semántico");
});

test("dot de vectores normalizados iguales es 1", () => {
  ok(Math.abs(dot([0.6, 0.8], [0.6, 0.8]) - 1) < 1e-9, "dot incorrecto");
});

test("bestSentence elige la frase que responde", () => {
  const text = "Luz al día descarga datos de REE. Los agregados se calculan con DuckDB en SQL. La web se publica en GitHub Pages.";
  eq(bestSentence(text, tokenize("¿Con qué base de datos se calculan los agregados?")).sentence, "Los agregados se calculan con DuckDB en SQL.");
});

test("bestSentence no premia una lista enorme solo por ser larga", () => {
  const filler = Array.from({ length: 60 }, (_, i) => `palabra${i}`).join(" ");
  const text = `Los datos se actualizan cada día a las 20:45.\n\nLista de cosas datos actualizan ${filler}.`;
  eq(bestSentence(text, tokenize("¿Cuándo se actualizan los datos?")).sentence, "Los datos se actualizan cada día a las 20:45.");
});

test("rankSentences prioriza el significado y desempata con palabras y posición", () => {
  const ranked = rankSentences([
    { sentence: "A", semantic: 0.80, lexical: 9, rank: 0 },
    { sentence: "B", semantic: 0.86, lexical: 0, rank: 2 },
    { sentence: "C", semantic: 0.86, lexical: 2, rank: 2 },
  ]);
  eq(ranked.map((r) => r.sentence), ["C", "B", "A"]);
  eq(lexicalScore("Los datos se agregan con DuckDB", tokenize("duckdb")), 1);
});

test("highlight marca solo los términos de la pregunta", () => {
  const parts = highlight("Las horas más baratas", tokenize("hora barata"));
  eq(parts.filter((p) => p.hit).map((p) => p.text), ["horas", "baratas"]);
  eq(parts.map((p) => p.text).join(""), "Las horas más baratas");
});

export function runAll() {
  return tests.map((t) => {
    try { t.fn(); return { name: t.name, ok: true }; }
    catch (e) { return { name: t.name, ok: false, error: e.message }; }
  });
}
