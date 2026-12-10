import { createContainer } from "./container.js"
import { ApiServer } from "./http/ApiServer.js"
import { opencodeRoutes } from "./routes/opencodeRoutes.js"
import { promotionRoutes } from "./routes/promotionRoutes.js"

/**
 * Entrypoint del sidecar backend (lo lanza Tauri como proceso hijo; también sirve para dev).
 *
 * Contrato con Tauri:
 * - stdout: línea `MEDFEX_BACKEND_READY {"port":47631}` cuando escucha (log plano a stderr).
 * - El token compartido vive en <dataDir>/token o en MEDFEX_BACKEND_TOKEN (env del sidecar).
 * - Termina con SIGTERM/SIGINT cerrando HTTP + host OpenCode.
 */
async function main(): Promise<void> {
  const container = createContainer()
  const extraRoutes = promotionRoutes(container)
  const api = new ApiServer(container.config, [...opencodeRoutes(container), ...extraRoutes], container.events)

  await api.start()
  await container.start()
  console.log(`MEDFEX_BACKEND_READY ${JSON.stringify({ port: container.config.port, host: container.config.host })}`)

  const shutdown = async () => {
    console.error("[backend] apagando…")
    await api.stop()
    await container.stop()
    process.exit(0)
  }
  process.once("SIGINT", () => void shutdown())
  process.once("SIGTERM", () => void shutdown())
}

main().catch((err) => {
  console.error("[backend] error fatal:", err)
  process.exit(1)
})
