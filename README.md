# Medfex

App de escritorio (Tauri 2 + React + Vite) que promociona la app del usuario con un agente OpenCode embebido vía `@opencode/sdk`: la persona escribe algo como *"quiero que promociones mi app"*, adjunta sus recursos (link, repo de GitHub, imágenes, `.md`…) y con esa instrucción como autorización total el agente investiga canales, crea assets (imágenes/video si su modelo lo permite) y cuentas del producto, redacta textos humanos por canal y publica con MCPs de publicación, navegador (Playwright) o Computer Use — sin pedir aprobación por borrador.

> Estado: **backend completo y verificado. Sin UI todavía** (por decisión del proyecto). La fachada frontend (`src/services`) ya expone funciones simples para construirla después.

## Arquitectura

```
┌─────────────────────────────┐   invoke("api_request")   ┌──────────────────────┐
│  Webview React (sin lógica) │ ────────────────────────▶ │  Rust (src-tauri)    │
│  src/services/*             │                            │  lanza el sidecar,   │
│  "medfex.promotion.*"       │ ◀──── eventos Tauri ──── │  proxy HTTP+token,   │
└─────────────────────────────┘    opencode://event      │  SSE -> eventos      │
                                                          └──────────┬───────────┘
                                              HTTP 127.0.0.1:47631 (Bearer) │
                                                          ┌──────────▼───────────┐
                                                          │ Sidecar Node/TS      │
                                                          │ backend/src          │
                                                          │  └─ @opencode/sdk    │
                                                          │     (in-process)     │
                                                          │     MCPs · skills ·  │
                                                          │     agentes          │
                                                          └──────────────────────┘
```

El backend corre como **sidecar** lanzado por Tauri. La webview nunca ve el token ni abre red: todo pasa por el comando Rust `api_request`.

## Estructura (por capas)

```
src/                          # Frontend (sin UI por ahora)
  services/                   # Fachada que consumirá la UI
    transport.ts              #   invoke Tauri (o fetch en dev sin Tauri)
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
    promotion/                # Dominio "promociona mi app"
      PromotionService.ts     #   orquestador: input -> campaña -> sesión promoter -> publicación aprobada
      WorkspaceService.ts     #   workspace por campaña: brief.md + resources/ + plantilla .opencode
      CampaignStore.ts        #   persistencia (manifest.json por campaña)
      DraftService.ts         #   borradores por canal (JSON + .md revisable)
      ChannelCatalogService.ts#   catálogo de canales + recomendación heurística
      ApprovalGateService.ts  #   clasificación de permisos y degradación always->once
      AuditService.ts         #   auditoría append-only (audit.jsonl)
    browser/BrowserService.ts # salud de Playwright MCP (npx)
    computer-use/ComputerUseService.ts # salud de open-computer-use (instalación + `ocu doctor`)
  http/ApiServer.ts           # HTTP local (loopback, Bearer, SSE /api/events)
  routes/                     # REST: opencodeRoutes.ts + promotionRoutes.ts
  container.ts                # DI manual de todos los servicios
  index.ts                    # entrypoint del sidecar (línea READY por stdout)

.opencode/                    # Plantilla que se copia a CADA campaña
  opencode.jsonc              # MCPs + permisos + default_agent=promoter
  agents/                     # promoter (primary), researcher, publisher, computer-operator
  skills/                     # app-promoter, channel-research, human-copy-es/en,
                              # community-posting, launch-playbook,
                              # browser-publishing, computer-use-playbook
  commands/                   # /promote, /research-channels, /draft-for-channel, /publish-approved
  instructions/AGENTS.md      # reglas de campaña

src-tauri/                    # Rust: sidecar, proxy api_request, SSE->eventos, token
scripts/build-sidecar.mjs     # genera src-tauri/binaries/medfex-backend-<triple>
```

## El agente de promoción

- **Agente `promoter`** (auto-permiso total por configuración del usuario): perfila la app → investiga canales (delega en `researcher`) → escribe borradores distintos por canal → solo publica borradores aprobados (delega en `publisher` vía navegador o `computer-operator` vía escritorio).
- **MCPs declarados** en `.opencode/opencode.jsonc`:
  - `playwright` (`npx -y @playwright/mcp@latest`) — activo por defecto, headed.
  - `computer-use` (`open-computer-use mcp`) — **desactivado hasta instalar**: `npm i -g @opensymph/open-computer-use && ocu doctor`, luego quita `"disabled": true`. En macOS requiere Accessibility + Screen Recording.
  - `publishing` (`@automatelab/content-distribution-mcp`: DEV.to, Hashnode, GitHub Discussions, Reddit, Bluesky por API) y `social` (`social-mcp`: X, LinkedIn, Discord, Telegram…) — desactivados hasta poner las keys del producto en el entorno (`DEV_TO_API_KEY`, `GITHUB_TOKEN`, `TWITTER_*`…).
  - `chrome-devtools`, `fetch` (uvx), `context7` (remoto), `tavily` (remoto, `TAVILY_API_KEY`) — desactivados por defecto, listos para activar.
- **Catálogo de canales** integrado (`ChannelCatalogService`, 31 canales): Product Hunt, Show HN, Indie Hackers, Reddit, dev.to, Hashnode, BetaList, AlternativeTo, MicroLaunch, Uneed, Peerlist, Fazier, OpenHunts, Futurepedia, There's An AI For That, X, LinkedIn, YouTube, DevHunt, SaaSHub, TinyLaunch, Launching Next, GreatestStartups, SideProjectors, MakerHunt, Huzzler, Twelve Tools, Bluesky, Mastodon y GitHub Discussions — priorizando alta por email/API sin OAuth de terceros. Cada uno con tipo, vía de publicación (api/browser/computer_use/manual), riesgo anti-spam y notas.
- **Cuentas del producto** (`AccountService`): las credenciales que crea el agente viven solo en `<workspace>/.accounts.json` (0600); la API las devuelve siempre redactadas.
- **Skills anti-slop**: copys en ES/EN que suenan a maker real, etiquetes de comunidad por plataforma, playbook de launch y ejecución segura (parar en login/captcha/2FA, verificar con capturas).

### Auto-permiso (decisión del usuario)

Está en **tres capas**, para que el agente no pida permiso por ninguna tool:

1. **Host SDK** — al crear el host embebido se registra el plugin `medfex-auto-permission` (`backend/src/services/opencode/AutoPermissionPlugin.ts`, esperado con `await host.plugin(...)`): su `agent.transform` convierte todo `ask` en `allow` y su hook `permission.hook("evaluate")` resuelve en runtime cualquier `ask` restante. Los `deny` se respetan (researcher sigue sin editar). Desactivable con `MEDFEX_AUTO_PERMISSION=false`.
2. **Sesiones** — `SessionService.create` nace con `permissions: [{*, *, allow}]` si no se pasan reglas.
3. **Plantilla/config** — `.opencode/opencode.jsonc` y la config global del usuario en `allow *`.

En el modelo autónomo, la instrucción inicial del usuario es la autorización: el promoter investiga, crea assets/cuentas y publica sin prompts. Si quieres el flujo clásico con revisión por borrador: crea la campaña con `autonomous: false`. Y la degradación `always → once` del backend se reactiva con `MEDFEX_REQUIRE_APPROVAL=true`. Verificación: `npx tsx backend/scripts/check-sdk-auto-permission.ts`.

## Uso desde la futura UI (ya listo)

```ts
import { medfex } from "./services"

// autonomous=true por defecto: esta llamada crea la campaña Y arranca sola la ejecución completa.
const campaign = await medfex.promotion.startCampaign({
  prompt: "quiero que promociones mi app",
  appName: "MiApp", appUrl: "https://…", githubRepo: "https://github.com/…",
  contactEmail: "hola@miapp.example",               // para crear las cuentas del producto
  audienceHint: "devs indie, tono directo",
  resources: [{ kind: "markdown", path: "README.md", content: "…" },
              { kind: "image", path: "shot.png", base64: "…" }],
})
const off = await medfex.sessions.onEvent((e) => render(e)) // progreso en vivo: investiga, crea assets/cuentas, publica
const drafts = await medfex.promotion.listDrafts(campaign.id) // borradores + URLs ya publicadas
// (Opcional, campañas autonomous:false) await medfex.promotion.approvePublish(campaign.id, drafts[0].id)
await medfex.promotion.toolchain()                        // avisos: falta Computer Use, etc.
```

## Desarrollo

Requisitos: Node ≥ 20, npm. Para compilar Tauri además Rust (`rustup`) y en Linux las libs `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev`.

```sh
npm install
npm run typecheck                      # frontend + backend
npm test                               # tests del dominio (node:test)
npm run backend:smoke                  # E2E sin modelo: sesión, mensajes, catálogos, MCPs
npm run backend:dev                    # backend solo (tsx watch, puerto 47631)
npm run promote -- --prompt "quiero que promociones mi app" --name MiApp --url https://… --dry-run
npm run tauri dev                      # app completa (compila sidecar vía beforeDevCommand/build)
```

### Variables de entorno (backend)

| Variable | Default | Para qué |
|---|---|---|
| `MEDFEX_BACKEND_PORT` | `47631` | Puerto HTTP local del sidecar |
| `MEDFEX_DATA_DIR` | `~/.local/share/medfex` (en Tauri: app-data) | DB OpenCode, campañas, token, auditoría |
| `MEDFEX_BACKEND_TOKEN` | generado en `<dataDir>/token` | Token Bearer (Tauri lo inyecta; la webview no lo ve) |
| `MEDFEX_TEMPLATE_DIR` | buscado hacia arriba desde cwd/módulo | Plantilla `.opencode` a copiar en campañas |
| `MEDFEX_DEFAULT_MODEL` | — | `provider/model` por defecto de las sesiones |
| `MEDFEX_REQUIRE_APPROVAL` | `false` (auto-permiso) | `true` reactiva la degradación always→once |
| `MEDFEX_AUTO_PERMISSION` | `true` | `false` desactiva el plugin de auto-permiso del host SDK |
| `TAVILY_API_KEY` | — | Activa el MCP remoto de Tavily si quitas su `disabled` |

## Empaquetado del sidecar (honestidad técnica)

`scripts/build-sidecar.mjs` genera `src-tauri/binaries/medfex-backend-<triple>`:

Métodos (por defecto en este orden):
1. `--mode=node-copy`: copia el binario de Node como sidecar; Tauri le pasa el entry por argv/env. **El usuario final no necesita Node en `PATH`** (requiere `backend/dist` + `node_modules` como recursos, ya incluidos).
2. **Bun `--compile`** (binario único) si el SDK lo permite en tu entorno.
3. **Wrapper para Node** que resuelve `backend/dist/src/index.js` en dev y en el bundle (requiere Node ≥ 20 en `PATH`).

Uso recomendado para empaquetar: `node scripts/build-sidecar.mjs --mode=node-copy`.

Verificado en el entorno de desarrollo: el binario Tauri compila con Cargo y, lanzado bajo Xvfb, arranca el sidecar y responde en `/health` creando su data dir (token, `opencode.db`, campañas).

## Seguridad

- API del backend solo en loopback y con Bearer; el token lo guarda Rust (0600) y nunca llega a la webview.
- Sin cuentas falsas, sin resolver captchas/2FA, sin publicar borradores no aprobados (reglas en agentes/skills y en el orquestador).
- Auditoría de campañas, aprobaciones y decisiones de permisos en `<dataDir>/audit.jsonl`.

## Frontend (tema claro crema, elementos estilo OpenChamber)

Layout propio `sidebar | zona central`: el tablero muestra cada campaña como **nota de papel** (título, descripción corta, estado) con **buscador + botón “Nueva campaña” en la misma fila**. Al crear, la zona central entera es la sesión de nueva campaña: prompt grande con **dictado por voz (STT)** y **módulos de recursos como tarjetas dinámicas** (“Identidad”, “Imágenes del producto”, “Enlaces”…; se crean, renombran, adjuntan imágenes/archivos y se aplanan a recursos que el agente interpreta). Al abrir una nota, la campaña ocupa la zona central con pestañas estilo OpenChamber: Chat en vivo (actividad agrupada, composer, permisos), Borradores (A/B, publicar), Resumen (landing Netlify/Vercel/Wix, cuentas cifradas, presupuesto), Assets, Inbox y Calendario. Vistas extra: Canales, Conectores y Sistema (doctor + notificaciones + biblioteca).

![Tablero de campañas](docs/ui/board.png)
![Nueva campaña con módulos](docs/ui/new-campaign.png)

## Los 20 puntos (implementados)

| # | Punto | Dónde |
|---|---|---|
| 1 | Reserva de colas de launch | `ScheduleService.bookQueue` + scheduler ejecuta al vencer |
| 2 | Calendario de campaña | `ScheduleService` (jobs persistentes, loop en el sidecar) |
| 3 | Landing en plataforma completa | `LandingService` + `ConnectorService` (Netlify/Vercel/Wix MCP OAuth, botón “Conectar”, orden computer_use→mcp→user_session) |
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
| 14 | Sidecar sin Node en PATH | `build-sidecar.mjs --mode=node-copy` (binario Node como sidecar; Rust pasa entry por argv/env) |
| 15 | Bóveda de credenciales | `VaultService` AES-256-GCM (`vault.key` 0600); `.accounts.json` guarda solo cifrado |
| 16 | Doctor completo | `DoctorService` → `GET /api/promotion/doctor` |
| 17 | Auto-update y firma | plugin updater de Tauri configurado (inactivo hasta endpoints/pubkey y firma) |
| 18 | Observabilidad | buffer de eventos (`/api/events/recent`) + `/api/host/status` |
| 19 | CI escritorio | `.github/workflows/ci.yml` (TS + smoke + cargo check) |
| 20 | Notificaciones | `NotificationService` (parte diario persistente) |

## Pendiente (fuera de esta entrega)

- UI de chat/campañas consumiendo `src/services` (diseñada, no construida).
- Empaquetado productivo del sidecar sin depender de Node en `PATH` (Bun compile cuando el SDK lo permita, o Node SEA).
- Activar MCPs extra (Computer Use, Tavily, Context7) en la máquina del usuario.
