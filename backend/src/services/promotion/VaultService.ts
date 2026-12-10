import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"

export class VaultService {
  private readonly key: Buffer

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true })
    const keyPath = join(dataDir, "vault.key")
    if (existsSync(keyPath)) {
      this.key = Buffer.from(readFileSync(keyPath, "utf8").trim(), "base64")
    } else {
      this.key = randomBytes(32)
      writeFileSync(keyPath, this.key.toString("base64"), { mode: 0o600 })
    }
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(12)
    const cipher = createCipheriv("aes-256-gcm", this.key, iv)
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
    const tag = cipher.getAuthTag()
    return `v1:${Buffer.concat([iv, tag, ciphertext]).toString("base64")}`
  }

  decrypt(encoded: string): string {
    if (!encoded.startsWith("v1:")) throw new Error("formato de vault no soportado")
    const raw = Buffer.from(encoded.slice(3), "base64")
    const iv = raw.subarray(0, 12)
    const tag = raw.subarray(12, 28)
    const ciphertext = raw.subarray(28)
    const decipher = createDecipheriv("aes-256-gcm", this.key, iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")
  }

  decryptOrLegacy(value: string | undefined): string | undefined {
    if (!value) return undefined
    return value.startsWith("v1:") ? this.decrypt(value) : value
  }
}
