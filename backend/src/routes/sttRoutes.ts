import type { Route } from "../transport/RequestDispatcher.js"
import type { AppContainer } from "../container.js"

export function sttRoutes(c: AppContainer): Route[] {
  return [
    { method: "GET", pattern: "/api/stt/status", handler: () => c.stt.status() },
    { method: "POST", pattern: "/api/stt/transcribe", handler: ({ body }) => c.stt.transcribe({ audioBase64: body?.audioBase64, language: body?.language }) },
  ]
}
