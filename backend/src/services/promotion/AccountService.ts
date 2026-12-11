import { join } from "node:path"
import type { AccountRecord } from "../../types/promotion.js"
import { badRequest } from "../errors.js"
import { readJsonArray, writeFileAtomicSync } from "../jsonStore.js"
import type { CampaignStore } from "./CampaignStore.js"
import type { VaultService } from "./VaultService.js"
import { createLogger } from "../logger.js"

const accountLog = createLogger("accounts")

interface StoredAccount extends AccountRecord {

  password?: string

  passwordEncrypted?: string
}

export class AccountService {
  constructor(
    private readonly campaigns: CampaignStore,
    private readonly vault?: VaultService,
  ) {}

  private path(campaignID: string): string {
    return join(this.campaigns.get(campaignID).workspaceDir, ".accounts.json")
  }

  private readAll(campaignID: string): StoredAccount[] {
    return readJsonArray<StoredAccount>(this.path(campaignID))
  }

  register(campaignID: string, input: { channelID: string; username: string; email?: string; profileUrl?: string; password?: string }) {
    if (typeof input?.channelID !== "string" || !input.channelID.trim() || typeof input.username !== "string" || !input.username.trim()) throw badRequest("channelID y username son obligatorios")
    const all = this.readAll(campaignID)
    const entry: StoredAccount = {
      channelID: input.channelID,
      username: input.username,
      email: input.email,
      profileUrl: input.profileUrl,

      passwordEncrypted: input.password && this.vault ? this.vault.encrypt(input.password) : undefined,
      password: input.password && this.vault ? undefined : input.password,
      createdAt: all.find((a) => a.channelID === input.channelID && a.username === input.username)?.createdAt ?? Date.now(),
    }
    const next = [...all.filter((a) => !(a.channelID === entry.channelID && a.username === entry.username)), entry]
    writeFileAtomicSync(this.path(campaignID), JSON.stringify(next, null, 2), { mode: 0o600 })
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
