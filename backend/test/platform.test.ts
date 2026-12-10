import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { VaultService } from "../src/services/promotion/VaultService.js"
import { AccountService } from "../src/services/promotion/AccountService.js"
import { WorkspaceService } from "../src/services/promotion/WorkspaceService.js"
import { CampaignStore } from "../src/services/promotion/CampaignStore.js"

test("VaultService cifra/descifra y detecta manipulación", () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-vault-"))
  const vault = new VaultService(dir)
  const enc = vault.encrypt("secreto-123")
  assert.match(enc, /^v1:/)
  assert.doesNotMatch(enc, /secreto/)
  assert.equal(vault.decrypt(enc), "secreto-123")
  const raw = Buffer.from(enc.slice(3), "base64")
  raw[20] = raw[20]! ^ 0xff
  const tampered = `v1:${raw.toString("base64")}`
  assert.throws(() => vault.decrypt(tampered))
  assert.equal(vault.decryptOrLegacy("plano-legacy"), "plano-legacy")
})

test("AccountService con vault persiste solo cifrado", () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-accvault-"))
  const campaignsDir = join(dir, "campaigns")
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(new WorkspaceService(campaignsDir).createWorkspace({ prompt: "promociona", appName: "VaultApp" }))
  const accounts = new AccountService(store, new VaultService(dir))
  accounts.register(campaign.id, { channelID: "devhunt", username: "vaultapp", password: "no-debe-verse-en-claro" })
  const raw = readFileSync(join(campaign.workspaceDir, ".accounts.json"), "utf8")
  assert.doesNotMatch(raw, /no-debe-verse-en-claro/)
  assert.equal(accounts.list(campaign.id)[0]?.passwordSet, true)
})
