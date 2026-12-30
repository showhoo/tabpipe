<p align="center"><img src="assets/logo.svg" width="108" alt="TabPipe"></p>

<h1 align="center">TabPipe (页流)</h1>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.fr.md">Français</a> · <b><a href="README.es.md">Español</a></b></p>

> **Conecta de forma segura cualquier pestaña autenticada de Firefox con tu terminal, tus scripts de shell y tus agentes de IA.**

**TabPipe** (`tabpipe@isot.si`) es una CLI de automatización del navegador diseñada desde cero (clean-room) con prioridad para Firefox, acompañada de un demonio local en loopback, servidor MCP y una extensión Manifest V3 100 % compatible con las políticas de Mozilla AMO, impulsada por una **arquitectura adaptativa de doble motor**:

| Motor | Transporte | ¿Requiere reiniciar? | Capacidades |
|---|---|---|---|
| **Engine 1 (Predeterminado)** | Event Page MV3 de Firefox + WebSocket loopback autenticado (`127.0.0.1`, latido de 20 s, protección contra DNS rebinding) | **Cero reinicios** | 22 primitivas de navegador (`tabs`, `open`, `close`, `focus`, `back`, `forward`, `reload`, `group` en FF 139+, `navigate`, `snapshot` `@e1/@e2` con recorrido de Open Shadow DOM, `click`, `fill`, `hover`, `select`, `press`, `scroll`, `wait`, `text`, `fetch` autenticado del mismo origen, `cookies`, `screenshot` en primer o segundo plano), concesión de pestañas por conteo de referencias, extracción semántica a Markdown `page read/links/tables/meta` |
| **Engine 2 (Auto-Upgrade)** | Firefox WebDriver BiDi (`--remote-debugging-port 9223`) con traducción bidireccional automática TabID ↔ BrowsingContext | Opcional (opt-in) | Entrada real de ratón y teclado `isTrusted=true` (`--trusted`), subida nativa de archivos (`upload`), capturas de página completa (`--full-page`), `eval` de JS sin restricciones |

---

## Adaptadores de sitios integrados (42 espacios de nombres · 83 comandos)

### 1. Abastecimiento industrial, licitaciones y verificación empresarial (8 espacios de nombres)
| Espacio de nombres | Comandos | Modo | Descripción |
|---|---|---|---|
| `1688` | `search`, `offer` | Sesión de Firefox | Búsqueda de proveedores industriales B2B en 1688 (con hidratación lazy-load) y tramos de precios/MOQ |
| `qcc` | `search`, `company` | Sesión de Firefox | Consulta de crédito empresarial QCC (企查查), código USCC y personal asegurado |
| `tianyancha` | `search` | Sesión de Firefox | Búsqueda en el registro mercantil Tianyancha (天眼查) |
| `cg95306` | `notices`, `detail` | Sesión de Firefox | Boletines de compras y licitaciones ferroviarias de China Railway (`cg.95306.cn`) |
| `cebpub` | `search` | Sesión de Firefox | Plataforma nacional de anuncios de licitaciones públicas de China |
| `jd` | `search` | Sesión de Firefox | Comparación de precios industriales y minoristas en vivo en JD.com |
| `taobao` | `search` | Sesión de Firefox | Búsqueda de productos y tiendas en Taobao / Tmall |
| `amazon` | `search`, `product` | Sesión de Firefox | ASIN de Amazon, precio, valoración, reseñas y especificaciones clave |

### 2. Marketing internacional y comunidades tecnológicas (12 espacios de nombres)
| Espacio de nombres | Comandos | Modo | Descripción |
|---|---|---|---|
| `producthunt` | `today`, `search` | Público + Sesión | Lanzamientos destacados del día en Product Hunt y búsqueda de productos |
| `youtube` | `search`, `video`, `transcript`, `comments` | Sesión de Firefox | Metadatos de vídeo, extracción de subtítulos con marcas de tiempo (`transcript`) y comentarios destacados |
| `linkedin` | `search`, `company` | Sesión de Firefox | Búsqueda de contenido B2B y resumen de perfiles de empresa en LinkedIn |
| `tiktok` | `search`, `profile` | Sesión de Firefox | Búsqueda de vídeos en TikTok y métricas de interacción de creadores |
| `x` | `timeline`, `search`, `profile` | Sesión de Firefox | Cronología principal de X / Twitter, búsqueda y publicaciones por cuenta |
| `reddit` | `hot`, `search`, `post` | Auto (HTTP + Sesión) | Tendencias por Subreddit, búsqueda y publicación completa + comentarios |
| `devto` | `top`, `article` | API pública | Artículos técnicos destacados en dev.to y lector completo en Markdown |
| `medium` | `tag`, `read` | RSS público + Sesión | Canales temáticos de Medium y lectura completa con sesión iniciada |
| `bluesky` | `feed` | API AT pública | Feed público de autores en Bluesky y métricas de interacción |
| `pinterest` | `search` | Sesión de Firefox | Búsqueda visual de pines en Pinterest y enlaces salientes |
| `gsc` | `queries` | Sesión de Firefox | Exportación de tabla de consultas principales de Google Search Console |
| `hackernews` | `top`, `new` | API pública | Historias principales y más recientes de Hacker News |

### 3. Espacios de IA (exportación de chats) y contenido / conocimiento (15 espacios de nombres)
| Espacio de nombres | Comandos | Modo | Descripción |
|---|---|---|---|
| `chatgpt` | `export`, `conversations` | Sesión de Firefox | Exportador multiturno de conversaciones de ChatGPT (`turn`, `role`, `content`) |
| `claude` | `export` | Sesión de Firefox | Exportador multiturno de conversaciones de Claude.ai |
| `gemini` | `export` | Sesión de Firefox | Exportador multiturno de conversaciones de Google Gemini |
| `deepseek` | `export` | Sesión de Firefox | Exportador de conversaciones y razonamiento de DeepSeek |
| `kimi` | `export` | Sesión de Firefox | Exportador de conversaciones de Kimi |
| `weixin` | `read`, `search` | Sesión de Firefox | Lector limpio de artículos de WeChat Official Account (`mp.weixin.qq.com`) y búsqueda |
| `douyin` | `hot`, `search` | Sesión de Firefox | Tendencias en tiempo real de Douyin y búsqueda de vídeos |
| `weibo` | `hot`, `search` | Público + Sesión | Ranking de tendencias de Weibo en tiempo real y búsqueda de publicaciones |
| `feishu` | `doc`, `minutes` | Sesión de Firefox | Lector de documentos Feishu / Lark y transcripción de actas con hablante y tiempo |
| `weread` | `search`, `shelf` | Público + Sesión | Búsqueda de libros en WeRead y estantería personal |
| `juejin` | `hot` | API pública | Artículos populares para desarrolladores en Juejin |
| `bilibili` | `hot`, `video`, `search` | Público + Sesión | Ranking popular de Bilibili, estadísticas BV y búsqueda con sesión |
| `xiaohongshu` | `feed`, `search` | Sesión de Firefox | Feed de exploración de Xiaohongshu (RedNote) y búsqueda por palabras clave |
| `zhihu` | `hot`, `search` | Sesión de Firefox | Lista de tendencias de Zhihu y búsqueda autenticada de preguntas y respuestas |
| `v2ex` | `hot`, `latest` | API pública | Temas populares y recientes para desarrolladores en V2EX |

### 4. Inteligencia de tiendas para desarrolladores y utilidades universales (7 espacios de nombres)
| Espacio de nombres | Comandos | Modo | Descripción |
|---|---|---|---|
| `amo` | `search`, `info`, `reviews` | API pública | Usuarios diarios en Mozilla AMO, valoraciones, compatibilidad con Android y reseñas |
| `cws` | `search`, `info` | HTTP público | Valoraciones en Chrome Web Store, número de reseñas, escala de usuarios y fecha de actualización |
| `npm` | `search`, `info` | API pública | Búsqueda de paquetes npm, dependencias y descargas de los últimos 30 días |
| `pypi` | `info` | API pública | Metadatos de paquetes Python PyPI, licencia y versiones compatibles |
| `github` | `trending`, `repo`, `issues`, `issue`, `prs`, `pr`, `notifications` | Público + Sesión | Repositorios GitHub Trending, inspección de repos/issues/PRs y notificaciones |
| `arxiv` | `search` | API pública | Últimos preprints de arXiv mediante el feed oficial Atom |
| `page` | `read`, `links`, `tables`, `meta` | Sesión de Firefox | Lector semántico DOM a Markdown, extractor de enlaces, tablas HTML -> CSV/JSON, auditoría SEO/JSON-LD |

---

## Inicio rápido

Requiere **Node.js >= 22.0.0**:

```bash
npm install
npm run build

# Los adaptadores públicos funcionan al instante (sin necesidad de navegador)
node dist/cli/main.js hackernews top --limit 10
node dist/cli/main.js v2ex hot --limit 10 --format md
node dist/cli/main.js adapters search export
node dist/cli/main.js adapters run examples/adapters/lobsters-hot.yaml --limit 5

# Diagnosticar entorno, estado de Engine 1 y Engine 2 y políticas de seguridad
node dist/cli/main.js doctor
```

---

## Conectar Firefox (Engine 1 — Sin reinicio)

1. Carga [`extension/manifest.json`](extension/manifest.json) temporalmente desde `about:debugging#/runtime/this-firefox` (o instala `dist-extension/tabpipe-firefox-0.2.0.xpi` generado con `npm run ext:build`).
2. Ejecuta el emparejamiento en un clic (abre automáticamente la página local `/pair` en Firefox, o pega `tabpipe daemon token` en el popup de **TabPipe**):
   ```bash
   tabpipe pair
   ```
3. Controla y extrae tus pestañas autenticadas de Firefox desde la terminal (`--out <archivo>` detecta automáticamente `.md`, `.csv`, `.json`, `.yaml` o `.ndjson` conservando hasta 16.000 caracteres por celda):
   ```bash
   tabpipe browser tabs
   tabpipe browser snapshot
   tabpipe browser text ".article-title"
   tabpipe browser wait ".loaded" --timeout 5000
   tabpipe browser select "#country" "Germany"
   tabpipe browser back
   tabpipe page read --out article.md
   tabpipe page tables --out specs.csv
   tabpipe chatgpt export --out conversation.md

   # Crear plantilla y validar estáticamente adaptadores YAML personalizados
   tabpipe adapters init myportal notices --browser
   tabpipe adapters validate ~/.config/tabpipe/adapters/myportal-notices.yaml
   ```

---

## Activar Engine 2 (WebDriver BiDi — Opcional)

Inicia Firefox con `--remote-debugging-port 9223` (o configura `TABPIPE_BIDI_URL=ws://127.0.0.1:9223/session`). El enrutador adaptativo de TabPipe traduce automáticamente los IDs de pestaña y actualiza a Engine 2 cuando una acción requiere privilegios BiDi:

```bash
tabpipe browser click @e3 --trusted
tabpipe browser press Enter --trusted
tabpipe browser hover @e2 --trusted
tabpipe browser screenshot --full-page --out full.png
tabpipe browser upload "input[type=file]" ./report.pdf
```

---

## Servidor MCP (Claude Code / Codex / Cursor / Antigravity)

Inicia el servidor MCP JSON-RPC 2.0 por stdio:

```bash
tabpipe mcp
```

Ejemplo de configuración `mcpServers`:

```json
{
  "mcpServers": {
    "tabpipe": {
      "command": "npx",
      "args": ["-y", "tabpipe", "mcp"]
    }
  }
}
```

Expone 4 herramientas: `tabpipe_status`, `tabpipe_browser` (con ocultación predeterminada de secretos de cookies), `tabpipe_list_adapters` (con filtro por palabra clave) y `tabpipe_run_adapter` (con protección `confirmWrite` para adaptadores de escritura).

---

## Compilar paquete para Mozilla AMO

```bash
npm run check
```

Ejecuta la comprobación de tipos de TypeScript, la batería completa de pruebas unitarias y de regresión, y el empaquetador determinista en Node puro (`scripts/build-extension.mjs`), generando `dist-extension/tabpipe-firefox-0.2.0.xpi` y `dist-extension/tabpipe-firefox-0.2.0-source.zip`.

---

## Seguridad y cumplimiento con AMO

- **Transporte loopback reforzado**: Escucha exclusivamente en `127.0.0.1` con validación de cabecera `Host` contra DNS rebinding, verificación de `Origin` HTTP/WebSocket (`moz-extension://` / `chrome-extension://`) y token Bearer hexadecimal de 48 caracteres comparado en tiempo constante (permisos `0600`).
- **Política de dominios y compuerta de escritura**: Control de dominios permitidos/bloqueados (`tabpipe policy show|allow|block|mode`), esquema HTTP(S) obligatorio incluso en pestañas ya abiertas, confirmación explícita `--yes` para adaptadores `access: "write"` e interruptor de pausa en un clic desde el popup de Firefox.
- **Extensión MV3 100 % compatible con AMO**: Cero `eval()`, cero `new Function()`, cero `innerHTML` y cero ejecución de código remoto dentro de `extension/`. Declara `data_collection_permissions: { required: ["none"] }` para Firefox 140.0+.
- **Motor de expresiones en sandbox**: Evaluador recursivo seguro (con soporte para encadenamiento opcional `?.` y literales de arreglo) para tuberías YAML declarativas y adaptadores compatibles con OpenCLI (`tabpipe/compat/opencli`).

---

## Sitio web y licencia

- **Sitio web**: [https://isot.si/tabpipe/](https://isot.si/tabpipe/)
- **Licencia**: [MIT License](LICENSE) © 2026 [showhoo](https://github.com/showhoo)

## Mantenedor

<p>
  <a href="https://isot.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://isot.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://isot.si/assets/brand/badge-maintained-light.svg">
      <img alt="Powered by isot.si" src="https://isot.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
