// Búsqueda híbrida: semántica (embeddings) + palabras clave (BM25), combinadas por posición (RRF).
import { splitSentences } from "./chunk.js";

const STOPWORDS = new Set(
  ("a al algo algun alguna algunas alguno algunos ante antes aqui asi aun bajo bien cada como con contra cual cuales cuando " +
   "de del desde donde dos el ella ellas ello ellos en entre era eran es esa esas ese eso esos esta estaba estan estar este esto " +
   "estos fue fueron ha han hasta hay la las le les lo los mas me mi mis mucho muy nada ni no nos nosotros o os otra otras otro otros " +
   "para pero poco por porque que quien se sea segun ser si sido sin sobre son su sus tambien tan tanto te tiene tienen todo todos " +
   "tu tus un una unas uno unos usa usan ya yo the and of to in is for qué cuál cuáles cuánto cuántos cómo dónde quién cuando " +
   "hace hacer puede pueden debe usar")
    .split(/\s+/).map(fold),
);

/** Minúsculas y sin tildes, pero conservando la ñ (si no, «año» y «ano» serían lo mismo). */
export function fold(text) {
  return String(text).toLowerCase().normalize("NFD").replace(/ñ/g, "ñ").replace(/[̀-ͯ]/g, "");
}

/**
 * Raíz aproximada: plural a singular y, en palabras largas, solo los 6 primeros caracteres.
 * Así «agregar»/«agrega» o «actualizan»/«actualiza» coinciden (stemming ligero para español).
 */
export function stem(token) {
  let t = token;
  if (t.length > 4 && t.endsWith("es") && !t.endsWith("ses")) t = t.slice(0, -2);
  else if (t.length > 3 && t.endsWith("s")) t = t.slice(0, -1);
  return /^\d/.test(t) ? t : t.slice(0, 6);
}

/** Palabras significativas, sin tildes ni mayúsculas, reducidas a su raíz. */
export function tokenize(text) {
  return fold(text)
    .split(/[^a-z0-9ñ]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(stem);
}

export class BM25 {
  constructor(documents, { k1 = 1.4, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.docs = documents.map((d) => {
      const tf = new Map();
      for (const t of d) tf.set(t, (tf.get(t) || 0) + 1);
      return { tf, length: d.length };
    });
    this.avgLength = this.docs.reduce((s, d) => s + d.length, 0) / Math.max(1, this.docs.length);
    this.df = new Map();
    for (const d of this.docs) for (const t of d.tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
  }

  idf(term) {
    const n = this.docs.length;
    const df = this.df.get(term) || 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }

  score(queryTokens, index) {
    const d = this.docs[index];
    let s = 0;
    for (const t of new Set(queryTokens)) {
      const f = d.tf.get(t);
      if (!f) continue;
      s += this.idf(t) * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.length) / this.avgLength)));
    }
    return s;
  }
}

/** Producto escalar: con vectores normalizados es la similitud coseno. */
export function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function ranks(scores) {
  const order = scores.map((s, i) => [s, i]).sort((x, y) => y[0] - x[0]);
  const rank = new Array(scores.length);
  order.forEach(([, i], r) => (rank[i] = r + 1));
  return rank;
}

/**
 * Devuelve los `k` fragmentos más relevantes. Cada lista (semántica y BM25) aporta
 * 1/(60 + posición): un fragmento bien situado en ambas sube; uno que solo coincide en
 * palabras o solo «se parece» también puede aparecer.
 */
export function hybridSearch({ queryVector, queryTokens, vectors, bm25, k = 5, rrfK = 60 }) {
  const semantic = vectors.map((v) => dot(queryVector, v));
  const keyword = vectors.map((_, i) => bm25.score(queryTokens, i));
  const rs = ranks(semantic);
  const rk = ranks(keyword);
  return vectors
    .map((_, i) => ({
      index: i,
      score: 1 / (rrfK + rs[i]) + (keyword[i] > 0 ? 1 / (rrfK + rk[i]) : 0),
      semantic: semantic[i],
      keyword: keyword[i],
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/**
 * La frase del fragmento que más términos de la pregunta contiene (ponderados por su
 * rareza). Las frases de más de 25 palabras se penalizan: si no, una lista larga
 * «ganaría» solo por tener muchas palabras.
 */
export function bestSentence(text, queryTokens, idf = () => 1) {
  const wanted = new Set(queryTokens);
  let best = { sentence: "", score: -1 };
  for (const sentence of splitSentences(text)) {
    const tokens = tokenize(sentence);
    const present = new Set(tokens);
    let score = 0;
    for (const t of wanted) if (present.has(t)) score += idf(t);
    score /= 1 + Math.max(0, tokens.length - 25) / 25;
    if (score > best.score) best = { sentence, score };
  }
  return best;
}

/** Puntuación por palabras de una frase: términos de la pregunta ponderados por rareza, penalizando frases muy largas. */
export function lexicalScore(sentence, queryTokens, idf = () => 1) {
  const tokens = tokenize(sentence);
  const present = new Set(tokens);
  let score = 0;
  for (const t of new Set(queryTokens)) if (present.has(t)) score += idf(t);
  return score / (1 + Math.max(0, tokens.length - 25) / 25);
}

/**
 * Elige la frase que responde entre las candidatas de los mejores fragmentos.
 * Manda la similitud semántica con la pregunta; las palabras clave y la posición del
 * fragmento solo desempatan.
 */
export function rankSentences(candidates, { lexicalWeight = 0.004, rankPenalty = 0.004 } = {}) {
  return candidates
    .map((c) => ({ ...c, score: c.semantic + lexicalWeight * c.lexical - rankPenalty * c.rank }))
    .sort((a, b) => b.score - a.score);
}

/** Trocea un texto en partes marcadas o no según contengan términos de la pregunta. */
export function highlight(text, queryTokens) {
  const wanted = new Set(queryTokens);
  const out = [];
  for (const piece of text.split(/([\p{L}\p{N}]+)/u)) {
    if (!piece) continue;
    const hit = /[\p{L}\p{N}]/u.test(piece) && tokenize(piece).some((t) => wanted.has(t));
    const last = out[out.length - 1];
    if (last && last.hit === hit) last.text += piece;
    else out.push({ text: piece, hit });
  }
  return out;
}
