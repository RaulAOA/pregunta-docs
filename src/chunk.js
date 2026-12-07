// Troceado de documentos: texto → fragmentos de tamaño parecido, cortados en frases y con su origen.

export function normalizeWhitespace(text) {
  return String(text ?? "")
    .replace(/­/g, "")            // guiones blandos de los PDF
    .replace(/(\w)-\n(\w)/g, "$1$2")   // palabras partidas a final de línea
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ +([,;:)])/g, "$1")      // «texto , más» de algunos PDF → «texto, más»
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Divide en frases sin romper números («3,5»), abreviaturas comunes ni siglas.
 * Una línea en blanco siempre separa: así cada viñeta o fila de tabla es su propia «frase».
 * Los saltos de línea sueltos (texto ajustado de un PDF) se unen.
 */
export function splitSentences(text) {
  const out = [];
  for (const paragraph of normalizeWhitespace(text).split(/\n\s*\n/)) {
    const clean = paragraph.replace(/\n+/g, " ").trim();
    if (!clean) continue;
    const start = out.length;
    for (const p of clean.split(/(?<=[.!?…])\s+(?=[¿¡«"(A-ZÁÉÍÓÚÑ0-9])/u)) {
      const prev = out.length > start ? out[out.length - 1] : null;
      if (prev && /\b(?:Sr|Sra|Dr|Dra|art|núm|pág|etc|p\. ej|ej|aprox)\.$/i.test(prev)) out[out.length - 1] = `${prev} ${p}`;
      else if (p.trim()) out.push(p.trim());
    }
  }
  return out;
}

/**
 * Markdown → secciones de texto plano con su título. Dentro de cada sección, cada
 * párrafo, viñeta o fila de tabla queda separado por una línea en blanco; las líneas
 * de un mismo párrafo ajustado se unen.
 */
export function markdownSections(markdown) {
  const sections = [];
  let title = null;
  let paragraphs = [];
  let current = null;
  let inCode = false;
  const endParagraph = () => {
    if (current) paragraphs.push(current);
    current = null;
  };
  const flush = () => {
    endParagraph();
    const text = paragraphs.join("\n\n").trim();
    if (text) sections.push({ section: title, text });
    paragraphs = [];
  };
  for (const raw of String(markdown).split(/\r?\n/)) {
    if (/^\s*```/.test(raw)) { endParagraph(); inCode = !inCode; continue; }
    if (inCode) { if (raw.trim()) paragraphs.push(raw.trim()); continue; }
    const heading = raw.match(/^#{1,6}\s+(.+)$/);
    if (heading) {
      flush();
      title = stripMarkdown(heading[1]);
      continue;
    }
    const line = stripMarkdown(raw);
    const isItem = /^\s*([-*+]|\d+\.)\s+/.test(raw) || raw.trim().startsWith("|");
    if (!line) { endParagraph(); continue; }
    if (isItem) { endParagraph(); current = line; continue; }
    current = current ? `${current} ${line}` : line;
  }
  flush();
  return sections;
}

export function stripMarkdown(line) {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")          // imágenes
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")       // enlaces → texto
    .replace(/`{3}.*$/g, "")                       // vallas de código
    .replace(/[*_`>]+/g, "")
    .replace(/^\s*[-+]\s+/, "• ")
    .replace(/^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*$/, "") // separadores de tabla
    .replace(/\s*\|\s*/g, " · ")
    .replace(/^ · | · $/g, "")
    .trim();
}

/**
 * Trocea las partes de un documento ({page?, section?, text}) en fragmentos de unos
 * `size` caracteres. Se corta por frases y cada fragmento repite la última frase del
 * anterior (`overlap`) para no perder el contexto en la frontera.
 */
export function chunkParts(parts, { size = 700, overlap = 1 } = {}) {
  const chunks = [];
  for (const part of parts) {
    const sentences = splitSentences(part.text);
    let current = [];
    let length = 0;
    const push = () => {
      if (!current.length) return;
      // Entre frases, línea en blanco: así se puede volver a dividir sin juntar viñetas.
      chunks.push({ page: part.page ?? null, section: part.section ?? null, text: current.join("\n\n") });
    };
    for (const sentence of sentences) {
      if (length + sentence.length > size && current.length) {
        push();
        current = overlap ? current.slice(-overlap) : [];
        length = current.reduce((s, x) => s + x.length + 1, 0);
        if (length > size / 2) { current = []; length = 0; } // una frase larguísima no se arrastra
      }
      current.push(sentence);
      length += sentence.length + 1;
    }
    push();
  }
  return chunks.map((c, index) => ({ ...c, index }));
}

/** «pág. 3» o «§ Instalación», para citar el origen. */
export function locationLabel(chunk) {
  if (chunk.page != null) return `pág. ${chunk.page}`;
  if (chunk.section) return `§ ${chunk.section}`;
  return "";
}
