import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { AccountRecord } from "../../types/promotion.js"
import { badRequest } from "../errors.js"
import type { CampaignStore } from "./CampaignStore.js"

interface StoredAccount extends AccountRecord {
  password?: string
}

/**
 * Registro de cuentas que el agente crea para el producto durante una campaña autónoma.
 * Las credenciales viven ÚNICAMENTE en <workspace>/.accounts.json (0600, fuera del repo):
 * la persona es dueña de esas cuentas y debe rotarlas/exportarlas a su gestor.
 * La API pública SIEMPRE redacta la contraseña (devuelve passwordSet: boolean).
 */
export class AccountService {
  constructor(private readonly campaigns: CampaignStore) {}

  private path(campaignID: string): string {
    return join(this.campaigns.get(campaignID).workspaceDir, ".accounts.json")
  }

  private readAll(campaignID: string): StoredAccount[] {
    const path = this.path(campaignID)
    if (!existsSync(path)) return []
    try {
      return JSON.parse(readFileSync(path, "utf8")) as StoredAccount[]
    } catch {
      return []
    }
  }

  /** Registra (o actualiza por channelID+username) una cuenta. Devuelve la versión redactada. */
  register(campaignID: string, input: { channelID: string; username: string; email?: string; profileUrl?: string; password?: string }) {
    if (!input.channelID?.trim() || !input.username?.trim()) throw badRequest("channelID y username son obligatorios")
    const all = this.readAll(campaignID)
    const entry: StoredAccount = {
      channelID: input.channelID,
      username: input.username,
      email: input.email,
      profileUrl: input.profileUrl,
      password: input.password,
      createdAt: all.find((a) => a.channelID === input.channelID && a.username === input.username)?.createdAt ?? Date.now(),
    }
    const next = [...all.filter((a) => !(a.channelID === entry.channelID && a.username === entry.username)), entry]
    writeFileSync(this.path(campaignID), JSON.stringify(next, null, 2), { mode: 0o600 })
    return this.redact(entry)
  }

  list(campaignID: string) {
    return this.readAll(campaignID).map((a) => this.redact(a))
  }

  private redact(a: StoredAccount): AccountRecord & { passwordSet: boolean } {
    const { password, ...rest } = a
    return { ...rest, passwordSet: Boolean(password) }
  }
}
