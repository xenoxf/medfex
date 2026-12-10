import { createContainer } from "./container.js"
import { ApiServer } from "./http/ApiServer.js"
import { IpcServer } from "./transport/IpcServer.js"
import { RequestDispatcher } from "./transport/RequestDispatcher.js"
import { opencodeRoutes } from "./routes/opencodeRoutes.js"
import { promotionRoutes } from "./routes/promotionRoutes.js"
import { createLogger, errorMessage } from "./services/logger.js"

const bootLog = createLogger("boot")

/**
 * Entrypoint del worker backend. Lo lanza Rust (proceso padre) — no es un
 * servidor aparte: no escucha en ningún puerto.
 *
 * Transportes (ver ConfigService para la resolución):
 * - `ipc` (app empaquetada y cualquier lanzamiento por tuberías): NDJSON por
 *   stdin/stdout con Rust. Al cerrarse stdin (Rust sale), apaga limpio.
 *   stdout es solo protocolo IPC; logs a stderr. Primer frame: `{"ready":...}`.
 * - `http` (solo desarrollo manual en terminal): servidor loopback con token
 *   y SSE en /api/events, para poder usarlo desde un navegador/scripts.
 */
async function main(): Promise<void> {
  bootLog.info(`arrancando el backend (pid ${process.pid})`)
  const container = createContainer()
  const routes = [...opencodeRoutes(container), ...promotionRoutes(container)]
  const transport = container.config.transport ?? "ipc"
  bootLog.info(`config resuelta transporte=${transport} rutas=${routes.length} dataDir=${container.config.dataDir} campaignsDir=${container.config.campaignsDir} host=${container.config.host}:${container.config.port} modelo=${container.config.defaultModel ?? "por defecto de OpenCode"} autoPermiso=${container.config.autoPermission}`)
  bootLog.debug(`rutas registradas: ${routes.map((r) => `${r.method} ${r.pattern}`).join(" | ")}`)

  let stopTransport: () => Promise<void> = async () => {}
  let shuttingDown = false
  const shutdown = async () => {
    if (shuttingDown) return
    shuttingDown = true
    bootLog.info("apagando el backend: cierro el transporte y paro los servicios")
    await stopTransport().catch((err) => bootLog.warn("falló cerrar el transporte al apagar", errorMessage(err)))
    await container.stop().catch((err) => bootLog.warn("falló parar los servicios al apagar", errorMessage(err)))
    bootLog.info("backend apagado")
    process.exit(0)
  }
  process.once("SIGINT", () => { bootLog.info("señal SIGINT recibida"); void shutdown() })
  process.once("SIGTERM", () => { bootLog.info("señal SIGTERM recibida"); void shutdown() })

  await container.start()
  bootLog.info("contenedor de servicios iniciado")

  if (transport === "http") {
    const api = new ApiServer(container.config, routes, container.events)
    stopTransport = () => api.stop()
    await api.start()
    bootLog.info(`transporte HTTP escuchando en http://${container.config.host}:${container.config.port}`)
    console.log(`MEDFEX_BACKEND_READY ${JSON.stringify({ port: container.config.port, host: container.config.host, transport })}`)
    return
  }

  const dispatcher = new RequestDispatcher(container.config, routes)
  const ipc = new IpcServer(dispatcher, container.events, shutdown)
  stopTransport = async () => ipc.stop()
  await ipc.start()
  bootLog.info("transporte IPC listo: esperando frames NDJSON por stdin (stdout solo protocolo)")
}

main().catch((err) => {
  bootLog.error("error fatal al arrancar el backend", err)
  process.exit(1)
})
