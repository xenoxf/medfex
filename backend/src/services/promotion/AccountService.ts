import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { AccountRecord } from "../../types/promotion.js"
import { badRequest } from "../errors.js"
import type { CampaignStore } from "./CampaignStore.js"
import type { VaultService } from "./VaultService.js"
import { createLogger } from "../logger.js"

const accountLog = createLogger("accounts")

interface StoredAccount extends AccountRecord {
  /** legado en claro (solo lectura/migración) */
  password?: string
  /** cifrado con VaultService (formato preferido) */
  passwordEncrypted?: string
}

/**
 * Registro de cuentas que el agente crea para el producto durante una campaña autónoma.
 * Las credenciales viven ÚNICAMENTE en <workspace>/.accounts.json (0600, fuera del repo):
 * la persona es dueña de esas cuentas y debe rotarlas/exportarlas a su gestor.
 * La API pública SIEMPRE redacta la contraseña (devuelve passwordSet: boolean).
 */
export class AccountService {
  constructor(
    private readonly campaigns: CampaignStore,
    private readonly vault?: VaultService,
  ) {}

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
      // Con vault: solo se persiste cifrado. Sin vault (tests/dev): se mantiene el campo legado.
      passwordEncrypted: input.password && this.vault ? this.vault.encrypt(input.password) : undefined,
      password: input.password && this.vault ? undefined : input.password,
      createdAt: all.find((a) => a.channelID === input.channelID && a.username === input.username)?.createdAt ?? Date.now(),
    }
    const next = [...all.filter((a) => !(a.channelID === entry.channelID && a.username === entry.username)), entry]
    writeFileSync(this.path(campaignID), JSON.stringify(next, null, 2), { mode: 0o600 })
    accountLog.info(`cuenta registrada campaña=${campaignID} canal=${entry.channelID} usuario=${entry.username} clave=${entry.passwordEncrypted ? "cifrada en bóveda" : entry.password ? "legado" : "sin clave"}`)
    return this.redact(entry)
  }

  list(campaignID: string) {
    return this.readAll(campaignID).map((a) => this.redact(a))
  }

  private redact(a: StoredAccount): AccountRecord & { passwordSet: boolean } {
    const { password: _password, passwordEncrypted: _enc, ...rest } = a
    return { ...rest, passwordSet: Boolean(a.password || a.passwordEncrypted) }
  }
}
