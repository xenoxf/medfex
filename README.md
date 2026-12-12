# Medfex

App de escritorio (Tauri 2 + React + Vite) que promociona **cualquier cosa legítima** —una app, un producto a la venta, un servicio, un perfil freelance o de creador, un negocio local, un curso, un inmueble, un evento, una vacante o algo a medida— con un agente OpenCode embebido vía `@opencode/sdk`: la persona escribe algo como *"soy freelance y busco clientes"*, *"quiero vender mi ropa artesanal"* o *"promociona mi restaurante en Cali"*, adjunta sus recursos (link, tienda, perfil, repo, imágenes, `.md`…) y con esa instrucción como autorización total el agente perfila la oferta (categoría + objetivo), investiga canales de su mercado, crea assets (imágenes/video si su modelo lo permite) y cuentas del producto/negocio/perfil, redacta textos humanos por canal y publica con MCPs de publicación, navegador (Playwright) o Computer Use — sin pedir aprobación por borrador y sin asumir jamás que la persona es desarrolladora ni tiene una app. Las campañas antiguas con `appName`/`appUrl` siguen funcionando tal cual (son alias de `targetName`/`targetUrl`).

> Estado: **app completa** (backend + UI de un solo chat por campaña) y empaquetable para Windows, macOS (Apple Silicon) y Linux con la release de GitHub Actions (ver «Releases de escritorio»).

## Arquitectura

```
┌─────────────────────────────┐  invoke("api_request")  ┌──────────────────────────────┐
│  Webview React (sin lógica) │ ──────────────────────▶ │  Rust (src-tauri)            │
│  src/services/*             │                          │  ÚNICO proceso visible:      │
│                             │ ◀─── eventos Tauri ──── │  · lanza su worker interno   │
└─────────────────────────────┘    opencode://event     │  · IPC por tuberías (NDJSON) │
                                                       │  · hilo lector: respuestas   │
                                                       │    por id + eventos -> UI    │
                                                       └──────────────┬───────────────┘
                                          stdin/stdout (pipes, sin red) │
                                                       ┌──────────────▼───────────────┐
                                                       │ Worker backend TS            │
                                                       │ backend/src (dispatcher IPC) │
                                                       │  └─ @opencode/sdk            │
                                                       │     (in-process)             │
                                                       │     MCPs · skills · agentes  │
                                                       └──────────────────────────────┘
```

El backend **no es un servidor aparte**: no hay HTTP, ni puerto, ni token en la app empaquetada. Rust lanza el worker como hijo interno (`std::process`, sin plugin shell) y habla con él por tuberías con frames NDJSON (`{id,method,path,body}` → `{id,status,payload}`; eventos `{event}` sin id; primer frame `{ready}`). La webview solo ve `invoke("api_request")` y eventos `opencode://event`.

**Por qué el worker sigue siendo un proceso hijo y no un hilo de Rust (honestidad técnica):** el backend y `@opencode/sdk` son Node/Bun (`node:fs`, `child_process`, `worker_threads`, addons nativos `.node` de pty/photon/watcher, `bun:sqlite`); un runtime JS embebido en Rust (Boa/QuickJS/V8 sin Node) no puede ejecutarlo. La única vía a un solo proceso OS sería linkar libnode completo (~90MB, ABI exacto por plataforma) dentro del binario Rust: desproporcionado y frágil frente a empaquetar el worker dentro del bundle. El resultado práctico cumple el objetivo: **un único instalable/ejecutable visible** (`.app`, instalador NSIS o AppImage de un solo archivo), ningún servidor escuchando, nada que configurar, y ciclo de vida atado a Rust — al salir de la app se cierra stdin y el worker apaga limpio por EOF (sin huérfanos); si el worker muere, el hilo lector libera las peticiones pendientes con error y el siguiente `api_request` lo relanza.

En la app empaquetada la webview habla con Rust por `invoke("api_request")` y los eventos llegan por `opencode://event` (sin HTTP ni puerto). **Fuera de Tauri** (Vite en el navegador o la web desplegada) el mismo frontend usa el transporte HTTP: `src/services/transport.ts` hace `fetch` a `VITE_MEDFEX_API_URL` (defecto `http://127.0.0.1:47631`) con `VITE_MEDFEX_TOKEN`, y los eventos en vivo llegan por SSE (`GET /api/events`, leído con `fetch` para poder mandar el token). En local: `pnpm run backend:dev` en una terminal y `pnpm run dev` en otra, con el mismo token en `MEDFEX_BACKEND_TOKEN` y `VITE_MEDFEX_TOKEN`. **MVP sin token:** `MEDFEX_AUTH=none pnpm run backend:dev` y `pnpm run dev` sin `VITE_MEDFEX_TOKEN` — solo para local/red privada, nunca en un servidor abierto a internet.

El servidor HTTP con token + SSE (`backend/src/http/ApiServer.ts`) es el modo web/despliegue (`MEDFEX_TRANSPORT=http`): acepta orígenes extra exactos por `MEDFEX_CORS_ORIGINS` (además de localhost), usa `PORT` si la plataforma lo inyecta y no hay `MEDFEX_BACKEND_PORT`, y para `/api/events` acepta también `?token=` (los clientes SSE nativos no pueden mandar cabeceras). Ambas vías comparten el mismo `RequestDispatcher` (sin transporte). Ojo: `VITE_MEDFEX_TOKEN` queda visible en el JS servido — en un despliegue público hace falta login/proxy propio delante del backend, no exponer el token tal cual.

## Estructura (por capas)

```
src/                          # Frontend (sin UI por ahora)
  services/                   # Fachada que consumirá la UI
    transport.ts              #   invoke Tauri (único transporte; sin HTTP)
    sessionService.ts         #   sesiones, prompts, permisos, eventos en vivo
    promotionService.ts       #   campañas, borradores, aprobación, toolchain
    catalogService.ts         #   agentes, skills, modelos, MCPs, salud
    index.ts                  #   export `medfex` (un solo objeto)
  types/                      # DTOs (backend.ts, promotion.ts)

backend/src/                  # Backend TypeScript (corre en el sidecar)
  types/                      # config + tipos OpenCode/promoción
  services/
    config/ConfigService.ts   # env, rutas, token persistente
    opencode/                 # TODO el SDK envuelto:
      OpenCodeHostService.ts  #   OpenCode.create()/close(), reload de Location
      SessionService.ts       #   sesiones: crear, prompt, fork, shell, compact, inbox…
      EventService.ts         #   stream de eventos con fan-out + reconexión
      PermissionService.ts    #   permisos del agente (aprobar/rechazar, reglas guardadas)
      McpService.ts           #   estado de MCPs, alta/baja/conexión, catálogo de recursos
      CatalogServices.ts      #   agentes, skills, comandos, modelos, providers, proyectos, config
      FileService.ts          #   leer/listar/buscar/escribir archivos del workspace
      ExtraServices.ts        #   worktree, websearch, formularios, generate, references
    promotion/                # Dominio "promociona lo que sea" (categoría + objetivo universales)
      PromotionService.ts     #   orquestador: input -> campaña -> sesión promoter -> publicación aprobada
      WorkspaceService.ts     #   workspace por campaña: brief.md + resources/ + plantilla .opencode
      CampaignStore.ts        #   persistencia (manifest.json por campaña)
      DraftService.ts         #   borradores por canal (JSON + .md revisable)
      ChannelCatalogService.ts#   catálogo de canales + recomendación heurística
      ApprovalGateService.ts  #   clasificación de permisos y degradación always->once
      AuditService.ts         #   auditoría append-only (audit.jsonl)
    browser/BrowserService.ts # salud de Playwright MCP (npx)
    computer-use/ComputerUseService.ts # salud de Cua Driver (instalación + `cua-driver doctor`)
  transport/
    RequestDispatcher.ts      # lógica de rutas sin transporte (compartida IPC/HTTP)
    IpcServer.ts              # IPC por stdio (NDJSON): el camino de la app empaquetada
  http/ApiServer.ts           # HTTP loopback+Bearer+SSE: SOLO desarrollo opt-in
  routes/                     # rutas: opencodeRoutes.ts + promotionRoutes.ts
  container.ts                # DI manual de todos los servicios
  index.ts                    # entrypoint del worker (transporte ipc por defecto)

.opencode/                    # Plantilla que se copia a CADA campaña
  opencode.jsonc              # MCPs + permisos + default_agent=promoter
  agents/                     # promoter (primary), researcher, publisher, computer-operator
  skills/                     # app-promoter, channel-research, human-copy-es/en,
                              # community-posting, launch-playbook,
                              # browser-publishing, computer-use-playbook
  commands/                   # /promote, /research-channels, /draft-for-channel, /publish-approved
  instructions/AGENTS.md      # reglas de campaña

src-tauri/                    # Rust: lanza el worker interno, IPC por pipes, api_request, eventos->webview
scripts/build-sidecar.mjs     # genera src-tauri/binaries/medfex-backend-<triple> (el worker)
```

## El agente de promoción

- **Agente `promoter`** (auto-permiso total por configuración del usuario): perfila la oferta (categoría + objetivo) → investiga canales de su mercado (delega en `researcher`) → escribe borradores distintos por canal → publica en autonomía por fases (delega en `publisher` vía navegador o `computer-operator` vía escritorio).
- **MCPs declarados** en `.opencode/opencode.jsonc`:
  - `playwright` (`npx -y @playwright/mcp@0.0.87`) — activo por defecto, headed.
  - `cua-driver` (`cua-driver mcp`) — la app lo resuelve por `MEDFEX_COMPUTER_USE_BIN`/`CUA_DRIVER_PATH`, PATH o los directorios del instalador oficial (`~/.local/bin` en macOS/Linux, `%LOCALAPPDATA%\Programs\Cua\cua-driver\bin` en Windows) y, si no existe, lo instala sola la primera vez con el instalador oficial de Cua (versión fijada en `COMPUTER_USE_PINNED_VERSION`, telemetría desactivada); habilita el MCP en cada campaña al arrancar. `cua-driver doctor` guía los permisos: en macOS Accessibility + Screen Recording para **CuaDriver.app** (`cua-driver permissions grant`); en Linux, sesión de escritorio con AT-SPI2/D-Bus; en Windows, sesión interactiva iniciada.
  - `publishing` (`@automatelab/content-distribution-mcp`: DEV.to, Hashnode, GitHub Discussions, Reddit, Bluesky por API) y `social` (`social-mcp`: X, LinkedIn, Discord, Telegram…) — desactivados hasta poner las keys del producto en el entorno (`DEV_TO_API_KEY`, `GITHUB_TOKEN`, `TWITTER_*`…).
  - `chrome-devtools`, `fetch` (uvx), `context7` (remoto), `tavily` (remoto, `TAVILY_API_KEY`) — desactivados por defecto, listos para activar.
- **Catálogo de canales** integrado (`ChannelCatalogService`, 82 canales en todos los mercados): discovery tech (Product Hunt, Show HN, Indie Hackers, BetaList, AlternativeTo, OpenAlternative, Slant, SaaSHub, DevHunt, Uneed, Fazier, TinyLaunch, directorios IA…; sin login: Share Your Startup, Ignlab Launch, SoloLaunch, Hype Star, TheSaaSDir, SaaSLineup, TheDevToolsDir, MCP.Directory, Podcast Index y Console), comunidades y contenido (Reddit, DEV.to, Hashnode, Medium, Substack, Quora, Bluesky, Mastodon, GitHub Discussions), freelance y servicios (Contra, Upwork, Freelancer, Workana, PeoplePerHour, Guru, Behance, Dribbble, Peerlist, Clutch, GoodFirms, DesignRush), negocio local (Google Business Profile, Bing Places, Yelp, Foursquare, Yellow Pages, Hotfrog, Cylex, Brownbook), productos (Etsy, eBay, Facebook Marketplace, Pinterest), creadores (YouTube, TikTok, Instagram, SoundCloud, directorios de podcast), empleo (Remote OK, We Work Remotely, Wellfound) y eventos (Meetup, Eventbrite, Luma). Cada canal declara tipo, vía de publicación (api/browser/computer_use/manual), **acceso real** (sin cuenta / cuenta gratis / pago / manual / API), coste (free/freemium/paid), categorías y objetivos que sirve, nivel de login por fases, riesgo anti-spam y notas. La recomendación puntúa por categoría+objetivo detectados (o declarados) del texto de la persona, con bonus para lo publicable sin ella; el agente puede descubrir canales más allá del catálogo (skill `channel-research`).
- **Cuentas del producto** (`AccountService`): las credenciales que crea el agente viven solo en `<workspace>/.accounts.json` (0600); la API las devuelve siempre redactadas.
- **Skills anti-slop**: copys en ES/EN que suenan a maker real, etiquetes de comunidad por plataforma, playbook de launch y ejecución segura (parar en login/captcha/2FA, verificar con capturas).

### Auto-permiso (decisión del usuario)

Está en **una sola capa**, para que el agente no pida permiso por ninguna tool sin anular los `deny` de cada agente (la capa de sesión con `* allow` iría por encima de las reglas del agente y dejaba inútiles los `deny` de `computer-operator` o `researcher`):

1. **Host SDK** — al crear el host embebido se pasa el plugin `medfex-auto-permission` en `OpenCode.create({plugins:[...]})` (`backend/src/services/opencode/AutoPermissionPlugin.ts`): su `agent.transform` convierte todo `ask` de agente en `allow` y su hook `permission.hook("evaluate")` resuelve en runtime cualquier `ask` restante. Los `deny` se respetan (researcher sigue sin editar, computer-operator sigue sin shell). Desactivable con `MEDFEX_AUTO_PERMISSION=false`: sin plugin no hay allow automático en ningún sitio.

Las sesiones ya no nacen con un `* allow` de sesión y la plantilla `.opencode/opencode.jsonc` ya no declara permisos globales: mandan las reglas de cada agente y, si el auto-permiso está activo, el plugin.

En el modelo autónomo, la instrucción inicial del usuario es la autorización: el promoter investiga, crea assets/cuentas y publica sin prompts. Si quieres el flujo clásico con revisión por borrador: crea la campaña con `autonomous: false`. Y la degradación `always → once` del backend se reactiva con `MEDFEX_REQUIRE_APPROVAL=true`. Verificación: `npx tsx backend/scripts/check-sdk-auto-permission.ts`.

## Uso desde la futura UI (ya listo)

```ts
import { medfex } from "./services"

// autonomous=true por defecto: esta llamada crea la campaña Y arranca sola la ejecución completa.
const campaign = await medfex.promotion.startCampaign({
  prompt: "Soy programador freelance y busco clientes", // o "quiero vender mi ropa artesanal", "promociona mi restaurante en Cali"…
  targetName: "Ana Dev", targetUrl: "https://…",            // negocio/producto/perfil + enlace principal
  category: "freelance", goal: "clients",                    // opcionales: si faltan, se detectan del texto
  location: "Cali", services: ["desarrollo web"],
  contactEmail: "hola@ejemplo.example",                      // para crear las cuentas del producto/negocio/perfil
  audienceHint: "pymes que necesitan web, tono directo",
  resources: [{ kind: "markdown", path: "README.md", content: "…" },
              { kind: "image", path: "shot.png", base64: "…" }],
})
const off = await medfex.sessions.onEvent((e) => render(e)) // progreso en vivo: investiga, crea assets/cuentas, publica
const drafts = await medfex.promotion.listDrafts(campaign.id) // borradores + URLs ya publicadas
// (Opcional, campañas autonomous:false) await medfex.promotion.approvePublish(campaign.id, drafts[0].id)
await medfex.promotion.toolchain()                        // avisos: falta Computer Use, etc.
```

## Desarrollo

Requisitos: Node ≥ 20 y pnpm (gestor único del repo: `pnpm-lock.yaml`; el `packageManager` de `package.json` fija la versión en CI). Para compilar Tauri además Rust (`rustup`) y en Linux las libs `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev`.

```sh
pnpm install --frozen-lockfile
pnpm run typecheck                     # frontend + backend
pnpm test                              # tests del dominio (node:test)
pnpm run backend:smoke                 # E2E sin modelo (HTTP dev): sesión, mensajes, catálogos, MCPs
pnpm run backend:smoke:ipc             # E2E sin modelo por IPC real: spawn del worker + frames por tubería
pnpm run backend:dev                   # backend solo en terminal: HTTP dev opt-in (tsx watch, puerto 47631)
pnpm run promote -- --prompt "Promociona mi restaurante en Cali" --target "Restaurante Cali" --url https://… --goal bookings --dry-run
pnpm run tauri dev                     # app completa (compila sidecar vía beforeDevCommand/build)
pnpm run tauri build                   # bundle local (las tres plataformas se construyen en CI, ver abajo)
```

### Releases de escritorio (GitHub Actions)

La release se publica desde CI, nunca desde una máquina local: `.github/workflows/release.yml` compila en ejecutores nativos (`windows-latest`, `macos-latest`, `ubuntu-latest`), corre typecheck/`cargo check`, construye los bundles de cada OS (NSIS + MSI en Windows, DMG en macOS Apple Silicon, deb + rpm + AppImage en Linux), **instala/extrae cada paquete y arranca la app instalada** (`scripts/smoke-windows.ps1`, `scripts/smoke-macos.sh`, `scripts/smoke-linux.sh`), verifica que los siete artefactos existen con cabecera y versión correctas (`scripts/verify-release-artifacts.sh`) y solo entonces crea la GitHub Release con `SHA256SUMS.txt`. Para publicar: sube la versión en `package.json`, `src-tauri/tauri.conf.json` y `src-tauri/Cargo.toml` a la vez, crea el tag `v<versión>` (p. ej. `v0.1.0`) y pushea el tag. Sin tag, el workflow también se puede lanzar a mano (`workflow_dispatch`, con `publish=false` para solo compilar y verificar). Notas: la app **no lleva firma comercial ni notarización** (en macOS sí firma ad-hoc `-`; Windows mostrará SmartScreen y macOS pedirá abrir con clic derecho) — no se fabrican certificados; para firmarla hacen falta las credenciales del proyecto como secretos de CI.

### Variables de entorno (backend)

| Variable | Default | Para qué |
|---|---|---|
| `MEDFEX_TRANSPORT` | `ipc` si stdin no es una terminal (lo fija Rust al lanzar el worker); `http` en terminal interactiva | `ipc` = tuberías con Rust (app empaquetada); `http` = servidor de desarrollo |
| `MEDFEX_DATA_DIR` | `~/.local/share/medfex` (en Tauri: app-data) | DB OpenCode, campañas, auditoría |
| `MEDFEX_BACKEND_PORT` | `47631` | Puerto HTTP — solo modo `http` de desarrollo; en IPC se ignora |
| `MEDFEX_BACKEND_TOKEN` | generado en `<dataDir>/token` | Token Bearer — solo modo `http` de desarrollo; en IPC no existe |
| `MEDFEX_BACKEND_BIN` | auto (bundle/binaries) | Ruta manual al worker (dev); `MEDFEX_BACKEND_ENTRY`, entry JS del backend |
| `MEDFEX_TEMPLATE_DIR` | buscado hacia arriba desde cwd/módulo | Plantilla `.opencode` a copiar en campañas |
| — (fijado) | `openrouter/meta/muse-ember-1.1:free` | Modelo único siempre: Muse Ember 1.1 Free. Ni `MEDFEX_DEFAULT_MODEL` ni overrides lo cambian; las sesiones de campaña existentes se migran a él al arrancar y el selector solo ofrece sus dos rutas |
| `OPENROUTER_API_KEY` | — | Clave de OpenRouter: conecta ese proveedor en el SDK al arrancar para la ruta principal de Muse Ember 1.1 Free. También se lee de `<dataDir>/openrouter.key` (0600, fuera del repo). Nunca se commitea ni se imprime |
| — (fijado) | Muse Ember → SubQ Savant | Si el principal falla (cuota, auth, 5xx…), la app reintenta con la otra ruta de Muse Ember (`opencode/muse-ember-1.1-free`) y, solo si esa también falla, pasa a SubQ Savant 1.4 Free (`opencode/subq-savant-1.4-free`); nunca salta a otro modelo y `MEDFEX_MODEL_FALLBACKS` ya no aplica |
| `MEDFEX_REQUIRE_APPROVAL` | `false` (auto-permiso) | `true` reactiva la degradación always→once |
| `MEDFEX_AUTO_PERMISSION` | `true` | `false` desactiva el plugin de auto-permiso del host SDK |
| `TAVILY_API_KEY` | — | Activa el MCP remoto de Tavily si quitas su `disabled` |
| `MEDFEX_STT_ENGINE` | `auto` | Motor de dictado local: `auto` (whisper.cpp si está, si no faster-whisper), `whispercpp` o `faster-whisper`. Sin motor instalado, el botón de dictado queda desactivado con el motivo |
| `MEDFEX_WHISPER_BIN` / `MEDFEX_WHISPER_MODEL` | auto en `<dataDir>/stt/bin` y `<dataDir>/stt/models` | Binario `whisper-cli` y modelo `.bin` de whisper.cpp (recomendado `ggml-small.bin`) |
| `MEDFEX_STT_PYTHON` / `MEDFEX_STT_MODEL` / `MEDFEX_STT_LANG` | `python3` / `small` / `es` | Python con `faster-whisper` + `silero-vad` instalados, tamaño de modelo y idioma del dictado |
| `MEDFEX_STT_DEEPFILTER` | `false` | `1` activa DeepFilterNet (reduce ruido/música bajo la voz; pesado por PyTorch, solo si el Python lo tiene instalado). Silero VAD hace el recorte de tramos sin voz |

El dictado **no usa el reconocimiento de voz del navegador**: la interfaz graba el audio (`MediaRecorder`), lo pasa a WAV 16 kHz mono y el backend lo transcribe en local — primero recorta los tramos sin voz con Silero VAD (o por energía, sin Python) y/o limpia el ruido si DeepFilterNet está activo, y después transcribe con whisper.cpp o faster-whisper. Nada sale a ningún servicio de voz. Montaje en un comando: `scripts/install-stt.sh` (whisper.cpp + modelo `small` en `<dataDir>/stt`, `--model=base` para algo más ligero o `--faster-whisper` para el entorno Python) y arrancar con las variables que imprime al final. Lo que no hace: DeepFilterNet no se instala solo (pesa ~1 GB con PyTorch) y sin el Python de voz el recorte es por energía, no Silero.

## Empaquetado del worker (honestidad técnica)

La app se entrega como **un único instalable**: el bundle de Tauri (`.app` en macOS, instalador en Windows, AppImage de un solo archivo en Linux) contiene el ejecutable Rust y, dentro del mismo bundle, el worker del backend y sus recursos. Rust lo localiza en el bundle (o en `src-tauri/binaries/` en dev) y lo lanza internamente; el usuario nunca lo ve ni lo configura, y no hay ningún servidor escuchando.

`scripts/build-sidecar.mjs` (`pnpm run worker:build`) genera `src-tauri/binaries/medfex-backend-<triple>`:

Métodos (por defecto en este orden):
1. `--mode=node-copy` (**recomendado**): el binario de Node ES el worker; Rust le pasa el entry JS por argv. **El usuario final no necesita Node en `PATH`** (viajan `backend/dist` + `node_modules` como recursos del bundle).
2. **Bun `--compile`** (un solo binario con todo el backend): hoy **bloqueado** — el SDK referencia la dependencia opcional `@anthropic-ai/claude-agent-sdk`, que bun no puede bundlear (`Could not resolve`); si en tu entorno compila y arranca, úsalo.
3. **Wrapper para Node** que resuelve `backend/dist/src/index.js` en dev y en el bundle (requiere Node ≥ 20 en `PATH`).

Uso recomendado para empaquetar: `pnpm run worker:build -- --mode=node-copy` (es además el modo por defecto del script y el que usa `tauri.conf.json`).

Verificado en el entorno de desarrollo: `cargo check` limpio; binario Tauri compilado y lanzado bajo Xvfb arranca su worker IPC interno; y `pnpm run backend:smoke:ipc` ejerce el protocolo real contra el host del SDK (sesión, mensaje sintético, eventos por tubería y apagado limpio al cerrar stdin), sin abrir ningún puerto.

## Seguridad

- En la app empaquetada no hay API de red: la webview llega a Rust por `invoke` y Rust al worker por tuberías IPC (propiedad del proceso padre). El HTTP+Bearer+loopback existe solo en el modo de desarrollo opt-in.
- Sin cuentas falsas, sin resolver captchas/2FA, sin publicar borradores no aprobados (reglas en agentes/skills y en el orquestador).
- Auditoría de campañas, aprobaciones y decisiones de permisos en `<dataDir>/audit.jsonl`.

## Frontend (tema claro crema, elementos estilo OpenChamber)

La app está pensada para quien no programa: no hay barra lateral, ni cabecera, ni paneles técnicos, solo **`campañas`** como única pantalla. En el tablero y dentro de cada campaña, el botón **＋ Nueva campaña** siempre a mano. El tablero muestra cada campaña como **nota de papel** (título, descripción corta, estado) con buscador. Al crear, la persona describe lo que quiere promocionar (con selectores opcionales de **qué es** y **qué quiere conseguir**; si los deja en automático, se detectan de su texto) y añade el material que tenga (prompt grande con **dictado por voz local (Whisper en tu máquina; el audio no sale al navegador ni a ningún servicio)** y **módulos de recursos como tarjetas dinámicas**: “Identidad”, “Fotos y material”, “Enlaces”…; se adjuntan imágenes/archivos y se aplanan a recursos que el agente interpreta) y envía: esa es su única participación. Al abrir una nota, la campaña es **un solo chat**: ahí el agente cuenta en lenguaje llano lo que va haciendo («Publiqué tu oferta en Product Hunt: …», «Subí tu app a DevHunt: …», «Creé tu cuenta en …», «Tu página ya está en vivo en Netlify: …»), el progreso real (publicaciones, cuentas del producto, landing en vivo, comentarios) aparece como tarjetas en la misma conversación, y si el agente necesita que la persona inicie sesión en algún sitio, incrusta en el chat un bloque `medfex-login` que la app convierte en un botón («Ir a iniciar sesión» → «Ya inicié sesión, continuar» devuelve el control al agente en la misma sesión). Canales, conectores, borradores, assets, bandeja, calendario, sistema y ajustes siguen existiendo por dentro (servicios del backend y del agente vía `@opencode/sdk`), pero ya no son pantallas para la persona.

![Tablero de campañas](docs/ui/board.png)
![Nueva campaña con módulos](docs/ui/new-campaign.png)

## Los 20 puntos (implementados)

| # | Punto | Dónde |
|---|---|---|
| 1 | Reserva de colas de launch | `ScheduleService.bookQueue` + scheduler ejecuta al vencer |
| 2 | Calendario de campaña | `ScheduleService` (jobs persistentes, loop en el sidecar) |
| 3 | Landing en plataforma completa (solo bajo petición) | `LandingService` + `ConnectorService` (Netlify/Vercel/Wix MCP OAuth, orden computer_use→mcp→user_session); bloqueada salvo `websiteMode=create` (selector al crear la campaña o petición en el chat) |
| 4 | Pipeline de assets por canal | `AssetPipelineService` (plan generate/capture/record) |
| 5 | Bandeja única de respuestas | `ReplyInboxService` (+ respuesta sugerida) |
| 6 | Multicampaña (reuso) | `LibraryService.overview` (cuentas/assets/canales) |
| 7 | Modo siempre activo | revisión semanal recurrente (`weeklyReview`, cada 7 días) |
| 8 | Ranking con datos reales | `ChannelMetricsService.boostFor` en `recommendChannels` |
| 9 | Biblioteca de copy ganadora | `CopyLibraryService` |
| 10 | Anti-duplicados | `PublicationRegistryService` (mismo título / <7 días) |
| 11 | Frescura del catálogo | `CatalogFreshnessService` (chequeo vivo 30 días) |
| 12 | Presupuesto por campaña | `CampaignBudgetService` (coste/tokens reales + tope) |
| 13 | Variantes A/B | `DraftService.addVariant` |
| 14 | Worker sin Node en PATH + IPC sin servidor | `build-sidecar.mjs --mode=node-copy` + transporte IPC por tuberías lanzado por Rust (sin puerto/token) |
| 15 | Bóveda de credenciales | `VaultService` AES-256-GCM (`vault.key` 0600); `.accounts.json` guarda solo cifrado |
| 16 | Doctor completo | `DoctorService` → `GET /api/promotion/doctor` |
| 17 | Auto-update y firma | plugin updater de Tauri configurado (inactivo hasta endpoints/pubkey y firma) |
| 18 | Observabilidad | buffer de eventos (`/api/events/recent`) + `/api/host/status` |
| 19 | CI escritorio + release | `.github/workflows/ci.yml` (TS + smoke + cargo check) y `.github/workflows/release.yml` (build Win/mac/Linux + smoke de instaladores + verificación + GitHub Release por tag) |
| 20 | Notificaciones | `NotificationService` (parte diario persistente) |

## Pendiente (fuera de esta entrega)

- El sidecar viaja como binario Node copiado (`--mode=node-copy`): no necesita Node en `PATH`, pero el bundle incluye `node_modules` completo y por eso los instaladores pesan cientos de MB.
- Activar MCPs extra (Computer Use, Tavily, Context7) en la máquina del usuario.
