# IU · Formularios y encuestas

Herramienta web ligera para **crear, rellenar y analizar formularios**: encuestas de satisfacción,
inscripciones a eventos o cualquier cuestionario general. HTML, CSS y JavaScript puros: sin
dependencias, sin compilación y sin servidor.

**Demo:** https://raulaoa.github.io/IU/

## Formularios incluidos

| Formulario | Qué recoge |
|---|---|
| **Cómo vemos el fútbol en España (2026)** | Encuesta anónima de satisfacción sobre el consumo de fútbol: plataformas, gasto mensual, percepción del precio de la oferta legal, fragmentación entre operadores, uso de IPTV/webs no oficiales, bloqueos antipiratería y qué haría volver a lo legal. |
| **Confirmación de asistencia · Jornada Tech 2027** | Inscripción a un evento tecnológico: datos de contacto, perfil, modalidad presencial/online, días, temas de interés, talleres, alimentación, accesibilidad y consentimiento RGPD. |

## Funcionalidades

- **Formularios por pasos** con barra de progreso y validación (obligatorias, email, rangos, máximo de opciones).
- **Preguntas condicionales** (`showIf`): por ejemplo, los motivos de la piratería solo aparecen si la persona dice que la usa.
- **Tipos de pregunta**: texto corto y largo, email, número, fecha, opción única, opción múltiple (con «Otro»), desplegable, escala y consentimiento.
- **Resultados** con gráficos de barras, media/mediana/mínimo/máximo y lista de respuestas abiertas.
- **Exportar** a CSV (abre en Excel) o JSON, e **importar** respuestas JSON para juntar las de varios dispositivos.
- **Creador de formularios**: crea uno nuevo o duplica uno existente, con secciones, reordenación y exportación a JSON.
- Respuestas de prueba con un clic para ver los resultados.
- Modo oscuro automático, diseño adaptable a móvil y accesible por teclado.

## Uso

Abre `index.html` en el navegador, o publícalo con **GitHub Pages**
(*Settings → Pages → Deploy from a branch → `main` / root*).

Las rutas son por hash:

| Ruta | Vista |
|---|---|
| `#/` | Listado de formularios |
| `#/s/<id>` | Responder un formulario |
| `#/r/<id>` | Resultados |
| `#/crear` · `#/crear/<id>` | Crear, editar o duplicar |

## Dónde se guardan las respuestas

Por defecto, en el `localStorage` del navegador: ideal para demos o para recoger respuestas en
un mismo dispositivo (por ejemplo, una tablet en la entrada del evento).

Para recogerlas en un servidor, rellena `SUBMIT_URL` en [`js/config.js`](js/config.js) con un
endpoint que acepte `POST` JSON (Formspree, Google Apps Script, tu propia API…). Se envía:

```json
{ "surveyId": "futbol-espana", "surveyTitle": "…", "submittedAt": "2026-11-30T10:00:00Z", "answers": { "edad": "25–34" } }
```

## Añadir un formulario al proyecto

Diséñalo en el creador, pulsa **Exportar JSON** y pega el objeto en el array `BUILTIN_SURVEYS`
de [`js/surveys.js`](js/surveys.js). El formato de cada pregunta está documentado al inicio de ese archivo.

## Estructura

```
index.html
css/styles.css
js/config.js     configuración (endpoint opcional)
js/surveys.js    definición de los formularios incluidos
js/store.js      persistencia en localStorage
js/app.js        router y vistas (inicio, formulario, resultados, creador)
```

## Licencia

MIT
