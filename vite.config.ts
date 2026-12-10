import { defineConfig, type Plugin } from "vite"
import react from "@vitejs/plugin-react"

function medfexDevLogPlugin(): Plugin {
  return {
    name: "medfex-dev-log",
    configureServer(server) {
      server.httpServer?.once("listening", () => {
        const address = server.httpServer?.address()
        const where = typeof address === "object" && address ? `http://${server.config.server.host ?? "127.0.0.1"}:${address.port}` : "dev server"
        server.config.logger.info(`[medfex] dev server escuchando en ${where} — los logs de la web (console.log) aparecerán aquí y en DevTools con prefijo [medfex:scope]`)
      })
      server.middlewares.use("/__medfex__/log", (req, res, next) => {
        if (req.method !== "POST") return next()
        const chunks: Buffer[] = []
        let size = 0
        req.on("data", (chunk: Buffer) => {
          size += chunk.length
          if (size > 65_536) req.destroy()
          else chunks.push(chunk)
        })
        req.on("end", () => {
          try {
            const entry = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { level?: string; scope?: string; message?: string; args?: unknown[] }
            const argsText = (entry.args ?? []).map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")
            const line = `[medfex] [web:${entry.scope ?? "?"}] ${(entry.level ?? "info").toUpperCase()} ${entry.message ?? ""}${argsText ? ` ${argsText}` : ""}`
            if (entry.level === "error") server.config.logger.error(line)
            else if (entry.level === "warn") server.config.logger.warn(line)
            else server.config.logger.info(line)
          } catch {
            return
          } finally {
            res.writeHead(204)
            res.end()
          }
        })
        req.on("error", () => {
          res.writeHead(204)
          res.end()
        })
      })
    },
    handleHotUpdate(ctx) {
      ctx.server.config.logger.info(`[medfex] hot update: ${ctx.file}`)
    },
  }
}

export default defineConfig({
  plugins: [react(), medfexDevLogPlugin()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: "127.0.0.1",
    watch: { ignored: ["**/src-tauri/**", "**/backend/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari14",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
})
