import { createLogger, errorMessage } from "../logger.js"

const connectLog = createLogger("openrouter")

export const OPENROUTER_LABEL = "Medfex OpenRouter"
export const OPENROUTER_INTEGRATION_ID = "openrouter"

export interface OpenRouterHost {
  credential: {
    list: () => Promise<any>
    create: (input: any) => Promise<any>
    activate: (input: any) => Promise<void>
    remove: (input: any) => Promise<void>
  }
  integration: {
    connect: {
      key: (input: any) => Promise<void>
    }
  }
}

export type OpenRouterConnectStatus = "absent" | "already" | "connected-via-integration" | "connected-via-credential"

function credentialListOf(raw: unknown): Array<Record<string, any>> {
  if (Array.isArray(raw)) return raw as Array<Record<string, any>>
  const record = (raw ?? {}) as Record<string, any>
  return Array.isArray(record.data) ? record.data : []
}

export async function connectOpenRouter(host: OpenRouterHost, apiKey: string | undefined): Promise<OpenRouterConnectStatus> {
  const key = apiKey?.trim()
  if (!key) return "absent"

  let existing: Record<string, any> | undefined
  try {
    const credentials = credentialListOf(await host.credential.list())
    existing = credentials.find((entry) => entry.label === OPENROUTER_LABEL) ?? credentials.find((entry) => entry.integrationID === OPENROUTER_INTEGRATION_ID)
    const existingKey = typeof existing?.value?.key === "string" ? existing.value.key : undefined
    if (existing && existingKey === key) {
      connectLog.info("OpenRouter ya está conectado con la clave configurada; no repito la conexión")
      return "already"
    }
  } catch (err) {
    connectLog.debug("no pude listar credenciales al conectar OpenRouter; pruebo la conexión directa", errorMessage(err))
  }

  try {
    await host.integration.connect.key({ integrationID: OPENROUTER_INTEGRATION_ID, key, label: OPENROUTER_LABEL })
    connectLog.info("OpenRouter conectado en el SDK vía integration.connect.key")
    if (existing?.id) await host.credential.remove({ credentialID: existing.id }).catch(() => undefined)
    return "connected-via-integration"
  } catch (integrationErr) {
    connectLog.debug("integration.connect.key no aplicó para OpenRouter; pruebo con credential.create", errorMessage(integrationErr))
  }

  const created = (await host.credential.create({
    integrationID: OPENROUTER_INTEGRATION_ID,
    label: OPENROUTER_LABEL,
    value: { type: "key", key },
    activate: true,
  })) as Record<string, any>
  const createdId = typeof created?.id === "string" ? created.id : undefined
  if (createdId && existing?.id && existing.id !== createdId) {
    await host.credential.remove({ credentialID: existing.id }).catch((err) => connectLog.debug("no pude retirar la credencial anterior de OpenRouter", errorMessage(err)))
  }
  connectLog.info("OpenRouter conectado en el SDK vía credential.create")
  return "connected-via-credential"
}
