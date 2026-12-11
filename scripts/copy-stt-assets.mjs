import { copyFileSync, existsSync, mkdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import process from "node:process"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const source = join(root, "backend", "stt", "medfex_stt.py")
const targetDir = join(root, "backend", "dist", "stt")
if (!existsSync(source)) throw new Error(`No existe el helper de STT en ${source}`)
mkdirSync(targetDir, { recursive: true })
copyFileSync(source, join(targetDir, "medfex_stt.py"))
console.log(`[stt] helper copiado a ${join(targetDir, "medfex_stt.py")}`)
