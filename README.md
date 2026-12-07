# Pregunta a tus documentos

**Búsqueda semántica con citas (la parte de recuperación de un RAG), en el navegador.** Sube PDFs,
textos o Markdown y hazles preguntas: la app encuentra la frase que responde y cita el documento y
la página de donde sale. Todo se ejecuta en tu equipo y ningún documento se sube a ningún servidor.

**Pruébalo:** https://raulaoa.github.io/pregunta-docs/ · con ejemplos ya cargados: https://raulaoa.github.io/pregunta-docs/?demo=1

![Pregunta a tus documentos respondiendo con citas](docs/captura.png)

## Funcionalidades

- **Biblioteca persistente**: añade PDF, TXT o Markdown arrastrando o eligiendo archivos. Se guardan en el navegador (IndexedDB) y siguen ahí al recargar.
- **Búsqueda híbrida**: combina la búsqueda **semántica**, con vectores del modelo multilingüe e5-small, y la búsqueda por **palabras clave** (BM25), mediante *Reciprocal Rank Fusion*.
- **Respuesta con cita**: dentro de los mejores fragmentos elige la frase que más se parece a la pregunta y la enlaza con su documento y su página o sección.
- **Reconoce cuándo no sabe**: si ningún fragmento está claramente relacionado con la pregunta, lo dice en vez de inventarse una respuesta.
- **Fragmentos subrayados**: se ven los 5 fragmentos usados, con los términos de la pregunta marcados y sus puntuaciones semántica y por palabras.
- **Pensado para el español**: sin tildes ni mayúsculas al comparar, pero conservando la ñ, y con una reducción ligera de las palabras a su raíz («agregar» encuentra «agrega»).

## Tecnologías

JavaScript sin framework ni compilación (módulos ES) · [Transformers.js](https://huggingface.co/docs/transformers.js) 4 con `multilingual-e5-small` · [pdf.js](https://mozilla.github.io/pdf.js/) 6 · BM25 · IndexedDB · Web Workers · GitHub Actions · GitHub Pages

## Ejecutarlo en local

No hay nada que instalar. Solo hay que servir la carpeta por HTTP, porque los módulos y el worker no funcionan abriendo el archivo directamente:

```bash
git clone https://github.com/RaulAOA/pregunta-docs.git
cd pregunta-docs
python -m http.server 8000
# abre http://localhost:8000
```

## Cómo probarlo

1. Pulsa **Cargar documentos de ejemplo**. Son los README de otros proyectos míos; uno está convertido a PDF para probar la lectura página a página. La primera vez se descarga el modelo de búsqueda (unos 135 MB, contando el tokenizador).
2. Prueba las preguntas de ejemplo o escribe la tuya.
3. Haz clic en el número de la cita para ir al fragmento del que sale la respuesta.

Atajos por URL: `?demo=1` carga los ejemplos y hace la primera pregunta, y `?demo=1&p=2` hace la tercera.

Resultados reales con los documentos de ejemplo (3 documentos, 32 fragmentos):

| Pregunta | Respuesta | Fuente |
|---|---|---|
| ¿Dónde se guardan las respuestas de los formularios? | «Por defecto, en el localStorage del navegador…» | formularios-iu.md, § Dónde se guardan las respuestas |
| ¿Qué formatos de subtítulos se pueden exportar? | «Exporta a .txt, subtítulos .srt y .vtt, o copia el texto.» | voz-a-texto-guia.pdf, pág. 1 |
| ¿Qué tipos de pregunta admiten los formularios? | «Tipos de pregunta: texto corto y largo, email, número…» | formularios-iu.md, § Funcionalidades |
| ¿Cuál es la capital de Australia? | «No encuentro nada relacionado con esta pregunta en tus documentos.» | — |

Cada respuesta tarda entre 1 y 3 segundos en un portátil, contando la comparación frase a frase.

### Tests

La lógica que no depende del navegador (lectura de Markdown, troceado por frases, tokenización en español, BM25, búsqueda híbrida, elección de la frase y subrayado) tiene 16 tests que se ejecutan en Node y en el navegador:

```bash
npm test                     # Node 18 o superior
# o abre http://localhost:8000/tests/run.html
```

## Configuración

No necesita claves ni variables de entorno. El modelo se descarga del Hub de Hugging Face la primera vez y queda en la caché del navegador. Para cambiar de modelo, edita `src/worker.js`.

## Estructura

```
index.html          interfaz
style.css           estilos (modo claro y oscuro)
src/app.js          biblioteca, indexación, preguntas y presentación de la respuesta
src/worker.js       Web Worker con el modelo de embeddings (e5-small)
src/ingest.js       lectura de PDF (pdf.js), Markdown y texto plano
src/chunk.js        normalización, división en frases, secciones de Markdown y troceado
src/search.js       tokenización en español, BM25, búsqueda híbrida, elección de la frase y subrayado
src/store.js        persistencia en IndexedDB
ejemplos/           documentos de ejemplo (2 Markdown y 1 PDF)
tests/              tests de chunk.js y search.js (Node y navegador)
```

## Decisiones técnicas

- **Todo en el navegador.** Sin backend no hay costes ni límites de uso, y la privacidad es total: se pueden consultar contratos, apuntes o informes que no deberían subirse a ningún servicio.
- **Búsqueda híbrida en vez de solo vectores.** La búsqueda semántica entiende sinónimos y preguntas formuladas de otra manera, pero falla con nombres propios, cifras o siglas (DuckDB, PVPC, 20:15); BM25 los encuentra al momento. Combinarlas por posición (RRF) evita tener que calibrar puntuaciones de escalas distintas.
- **Troceado por frases y con origen.** Los fragmentos se cortan en frases y no mezclan páginas ni secciones, para poder citar «pág. 2» o «§ Datos». Cada fragmento repite la última frase del anterior para no perder contexto en la frontera, y las viñetas y filas de tabla se tratan como frases propias.
- **Prefijos de e5.** El modelo espera `query:` en las preguntas y `passage:` en los fragmentos; sin ellos la búsqueda empeora de forma notable.
- **Elección de la frase por significado.** Las frases de los 5 mejores fragmentos se comparan una a una con la pregunta usando el mismo modelo; las palabras clave y la posición del fragmento solo desempatan.
- **Sin redacción con un modelo de lenguaje, a propósito.** Probé a redactar la respuesta con Qwen2.5-0.5B ejecutado en el navegador. En la GPU devolvía texto sin sentido y en la CPU tardaba más de un minuto e ignoraba los fragmentos: respondía de memoria a preguntas que no estaban en los documentos. Preferí una respuesta extractiva fiable, con su cita, a una redactada que se inventa cosas. El siguiente paso natural sería conectar un modelo más grande mediante una API.
- **Errores encontrados al probar con datos reales.** pdf.js 6 cambió cómo se libera un documento; con WebGPU se descargaba la versión completa del modelo (487 MB en vez de 135 MB); y al quitar las tildes desaparecía también la ñ («año» acababa como «ano»). Todos están corregidos, y el de la ñ tiene su test.

## Licencia

MIT. El modelo `multilingual-e5-small` tiene licencia MIT; pdf.js y Transformers.js usan Apache 2.0.
