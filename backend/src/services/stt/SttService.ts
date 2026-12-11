import { execFile } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { availableParallelism, tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { randomUUID } from "node:crypto"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"
import type { BackendConfig } from "../../types/config.js"
import { badRequest, AppError } from "../errors.js"
import { createLogger, errorMessage } from "../logger.js"

const sttLog = createLogger("stt")
const exec = promisify(execFile)

export interface WavInfo {
  sampleRate: number
  channels: number
  bitsPerSample: number
  dataOffset: number
  dataLength: number
}

export interface SttProbe {
  fasterWhisper: boolean
  sileroVad: boolean
  deepFilterNet: boolean
}

export interface SttEngineStatus {
  ok: boolean
  detail: string
  bin?: string
  model?: string
  python?: string
}

export interface SttStatus {
  available: boolean
  engine: "whispercpp" | "faster-whisper" | null
  language: string
  model: string
  whisperCpp: SttEngineStatus
  fasterWhisper: SttEngineStatus
  vad: { silero: boolean; deepFilterNet: boolean; detail: string }
  detail: string
}

export interface SttTranscription {
  text: string
  engine: "whispercpp" | "faster-whisper"
  vadMode: "silero" | "energy" | "none"
  denoised: boolean
  language: string
  model: string
  durationMs: number
}

const MAX_AUDIO_BYTES = 25 * 1024 * 1024
const TARGET_SAMPLE_RATE = 16000

export function parseWav(buffer: Buffer): WavInfo {
  if (buffer.length < 44 || buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw badRequest("El audio dictado no es un WAV válido; graba la nota de nuevo con el botón de dictado")
  }
  let offset = 12
  let info: Partial<WavInfo> = {}
  while (offset + 8 <= buffer.length) {
    const chunkID = buffer.toString("ascii", offset, offset + 4)
    const chunkSize = buffer.readUInt32LE(offset + 4)
    if (chunkID === "fmt ") {
      info = {
        channels: buffer.readUInt16LE(offset + 10),
        sampleRate: buffer.readUInt32LE(offset + 12),
        bitsPerSample: buffer.readUInt16LE(offset + 22),
      }
    } else if (chunkID === "data") {
      info.dataOffset = offset + 8
      info.dataLength = Math.min(chunkSize, buffer.length - (offset + 8))
      break
    }
    offset += 8 + chunkSize + (chunkSize % 2)
  }
  if (!info.sampleRate || !info.channels || !info.bitsPerSample || info.dataOffset === undefined || !info.dataLength) {
    throw badRequest("El WAV dictado no trae cabecera fmt/data legible; graba la nota de nuevo")
  }
  return info as WavInfo
}

export function int16Samples(buffer: Buffer, wav: WavInfo): Int16Array {
  const count = Math.floor(wav.dataLength / 2)
  const samples = new Int16Array(count)
  for (let i = 0; i < count; i++) samples[i] = buffer.readInt16LE(wav.dataOffset + i * 2)
  return samples
}

export function energyTrimRange(samples: Int16Array, sampleRate: number): { start: number; end: number } {
  const frameSize = Math.max(1, Math.round(sampleRate * 0.03))
  const frames = Math.floor(samples.length / frameSize)
  if (frames === 0) return { start: 0, end: samples.length }
  const rms: number[] = []
  let peak = 0
  for (let f = 0; f < frames; f++) {
    let sum = 0
    for (let i = f * frameSize; i < (f + 1) * frameSize; i++) {
      const value = samples[i]! / 32768
      sum += value * value
    }
    const value = Math.sqrt(sum / frameSize)
    rms.push(value)
    if (value > peak) peak = value
  }
  const threshold = Math.max(0.01, peak * 0.08)
  let first = -1
  let last = -1
  for (let f = 0; f < frames; f++) {
    if (rms[f]! > threshold) {
      if (first < 0) first = f
      last = f
    }
  }
  if (first < 0) return { start: 0, end: samples.length }
  const pad = Math.round(sampleRate * 0.3)
  return {
    start: Math.max(0, first * frameSize - pad),
    end: Math.min(samples.length, (last + 1) * frameSize + pad),
  }
}

export function encodeWavPcm16(samples: Int16Array, sampleRate: number): Buffer {
  const dataBytes = samples.length * 2
  const buffer = Buffer.alloc(44 + dataBytes)
  buffer.write("RIFF", 0, "ascii")
  buffer.writeUInt32LE(36 + dataBytes, 4)
  buffer.write("WAVE", 8, "ascii")
  buffer.write("fmt ", 12, "ascii")
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write("data", 36, "ascii")
  buffer.writeUInt32LE(dataBytes, 40)
  for (let i = 0; i < samples.length; i++) buffer.writeInt16LE(samples[i]!, 44 + i * 2)
  return buffer
}

export function whisperCppArgs(model: string, wavPath: string, language: string, outBase: string, threads: number): string[] {
  return ["-m", model, "-f", wavPath, "-l", language, "-np", "-otxt", "-of", outBase, "-t", String(threads), "-nt"]
}

function isExecutableFile(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isFile()
  } catch {
    return false
  }
}

function findOnPath(names: string[]): string | undefined {
  for (const dir of (process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":")) {
    if (!dir) continue
    for (const name of names) {
      const candidates = process.platform === "win32" ? [join(dir, `${name}.exe`), join(dir, name)] : [join(dir, name)]
      for (const candidate of candidates) if (isExecutableFile(candidate)) return candidate
    }
  }
  return undefined
}

function lastJsonLine(stdout: string): Record<string, unknown> {
  const lines = stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(lines[i]!) as Record<string, unknown>
      if (parsed && typeof parsed === "object") return parsed
    } catch {
      continue
    }
  }
  throw new Error("la salida del proceso no traía JSON")
}

export class SttService {
  private readonly probes = new Map<string, Promise<SttProbe>>()
  private tail: Promise<unknown> = Promise.resolve()

  constructor(private readonly config: BackendConfig) {}

  private sttDir(): string {
    return this.config.sttDir ?? join(this.config.dataDir, "stt")
  }

  private scriptPath(): string | undefined {
    const here = dirname(fileURLToPath(import.meta.url))
    const candidates = [
      process.env.MEDFEX_STT_SCRIPT?.trim() || undefined,
      join(here, "../../../stt/medfex_stt.py"),
      join(here, "../../../../stt/medfex_stt.py"),
      join(this.sttDir(), "medfex_stt.py"),
      join(process.cwd(), "backend", "stt", "medfex_stt.py"),
      join(process.cwd(), "stt", "medfex_stt.py"),
    ].filter((candidate): candidate is string => Boolean(candidate))
    return candidates.find((candidate) => isExecutableFile(candidate))
  }

  private whisperModelPath(): string | undefined {
    if (this.config.whisperModel) return isExecutableFile(this.config.whisperModel) ? this.config.whisperModel : undefined
    const dir = this.sttDir()
    const preferred = ["ggml-small.bin", "ggml-base.bin", "ggml-tiny.bin", "ggml-medium.bin"]
    const candidates = [
      ...preferred.map((name) => join(dir, "models", name)),
      ...preferred.map((name) => join(dir, name)),
    ]
    const found = candidates.find((candidate) => isExecutableFile(candidate))
    if (found) return found
    const modelsDir = join(dir, "models")
    try {
      const extra = readdirSync(modelsDir).filter((name) => name.startsWith("ggml-") && name.endsWith(".bin")).sort()
      if (extra[0]) return join(modelsDir, extra[0])
    } catch {
      return undefined
    }
    return undefined
  }

  private whisperCppStatus(): SttEngineStatus {
    const binCandidates = [
      this.config.whisperCppBin,
      join(this.sttDir(), "bin", process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli"),
      join(this.sttDir(), "bin", "whisper-cpp"),
      join(this.sttDir(), process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli"),
    ].filter((candidate): candidate is string => Boolean(candidate))
    const explicitBin = this.config.whisperCppBin
    const bin = explicitBin
      ? (isExecutableFile(explicitBin) ? explicitBin : undefined)
      : (binCandidates.find((candidate) => isExecutableFile(candidate)) ?? findOnPath(["whisper-cli", "whisper-cpp", "whisper"]))
    const model = this.whisperModelPath()
    if (bin && model) return { ok: true, detail: `whisper.cpp listo (${model.split(/[\\/]/).pop()})`, bin, model }
    if (bin) return { ok: false, detail: `whisper.cpp en ${bin} pero sin modelo .bin en ${join(this.sttDir(), "models")}`, bin }
    if (explicitBin) return { ok: false, detail: `MEDFEX_WHISPER_BIN apunta a ${explicitBin} y no existe o no es ejecutable` }
    return { ok: false, detail: "whisper.cpp no encontrado; ejecuta scripts/install-stt.sh o define MEDFEX_WHISPER_BIN" }
  }

  private pythonCandidates(): string[] {
    return [
      this.config.sttPython,
      join(this.sttDir(), "venv", "bin", "python"),
      join(this.sttDir(), "venv", "Scripts", "python.exe"),
      join(this.sttDir(), "venv", "bin", "python3"),
    ].filter((candidate): candidate is string => Boolean(candidate))
  }

  private resolvePython(): string | undefined {
    if (this.config.sttPython) return isExecutableFile(this.config.sttPython) ? this.config.sttPython : undefined
    const configured = this.pythonCandidates().find((candidate) => isExecutableFile(candidate))
    if (configured) return configured
    return findOnPath(["python3", "python"])
  }

  private async probe(python: string): Promise<SttProbe> {
    const existing = this.probes.get(python)
    if (existing) return existing
    const pending = (async (): Promise<SttProbe> => {
      const script = this.scriptPath()
      if (!script) return { fasterWhisper: false, sileroVad: false, deepFilterNet: false }
      const { stdout } = await exec(python, [script, "probe"], { timeout: 20_000, maxBuffer: 4 * 1024 * 1024 })
      const parsed = lastJsonLine(stdout)
      return {
        fasterWhisper: parsed.fasterWhisper === true,
        sileroVad: parsed.sileroVad === true,
        deepFilterNet: parsed.deepFilterNet === true,
      }
    })()
    this.probes.set(python, pending)
    pending.catch(() => this.probes.delete(python))
    return pending
  }

  async status(): Promise<SttStatus> {
    const whisperCpp = this.whisperCppStatus()
    const python = this.resolvePython()
    const script = this.scriptPath()
    let probe: SttProbe = { fasterWhisper: false, sileroVad: false, deepFilterNet: false }
    let probeDetail = "sin Python para el motor rápido"
    if (python && script) {
      try {
        probe = await this.probe(python)
        probeDetail = probe.fasterWhisper ? "faster-whisper listo en el Python configurado" : "el Python configurado no tiene faster-whisper"
      } catch (err) {
        probeDetail = `no se pudo comprobar faster-whisper: ${errorMessage(err)}`
      }
    } else if (!script) {
      probeDetail = "script de voz (medfex_stt.py) no encontrado junto al backend"
    }
    const fasterWhisper: SttEngineStatus = python && probe.fasterWhisper
      ? { ok: true, detail: probeDetail, python }
      : { ok: false, detail: probeDetail, python }
    const vadDetail = probe.sileroVad
      ? "Silero VAD disponible (recorta música y silencios antes de transcribir)"
      : "sin Silero VAD; se usa recorte por energía como respaldo"
    const vad = { silero: probe.sileroVad, deepFilterNet: probe.deepFilterNet, detail: vadDetail }
    const preferred = this.config.sttEngine ?? "auto"
    let engine: SttStatus["engine"] = null
    if (preferred === "whispercpp" && whisperCpp.ok) engine = "whispercpp"
    else if (preferred === "faster-whisper" && fasterWhisper.ok) engine = "faster-whisper"
    else if (preferred === "auto" && whisperCpp.ok) engine = "whispercpp"
    else if (preferred === "auto" && fasterWhisper.ok) engine = "faster-whisper"
    else if (whisperCpp.ok) engine = "whispercpp"
    else if (fasterWhisper.ok) engine = "faster-whisper"
    const available = engine !== null
    return {
      available,
      engine,
      language: this.config.sttLanguage ?? "es",
      model: engine === "whispercpp" ? (whisperCpp.model?.split(/[\\/]/).pop() ?? "") : (this.config.sttModel ?? "small"),
      whisperCpp,
      fasterWhisper,
      vad,
      detail: available
        ? (engine === "whispercpp" ? whisperCpp.detail : fasterWhisper.detail)
        : `Sin motor de voz local. whisper.cpp: ${whisperCpp.detail}. faster-whisper: ${fasterWhisper.detail}. Ejecuta scripts/install-stt.sh`,
    }
  }

  async transcribe(input: { audioBase64?: string; language?: string }): Promise<SttTranscription> {
    const run = this.tail.then(() => this.transcribeLocked(input))
    this.tail = run.catch(() => undefined)
    return run
  }

  private async transcribeLocked(input: { audioBase64?: string; language?: string }): Promise<SttTranscription> {
    const startedAt = Date.now()
    const language = (input.language?.trim() || this.config.sttLanguage || "es").slice(0, 16)
    if (!input.audioBase64?.trim()) throw badRequest("Falta el audio dictado (audioBase64 vacío)")
    const bytes = Buffer.from(input.audioBase64, "base64")
    if (bytes.length === 0) throw badRequest("El audio dictado llegó vacío")
    if (bytes.length > MAX_AUDIO_BYTES) throw badRequest(`El audio dictado supera ${Math.round(MAX_AUDIO_BYTES / 1024 / 1024)} MB; dicta una frase más corta`)
    const status = await this.status()
    if (!status.available || !status.engine) {
      throw new AppError("STT_ENGINE_MISSING", 503, status.detail)
    }
    sttLog.info(`transcribiendo dictado bytes=${bytes.length} motor=${status.engine} idioma=${language}`)
    const workDir = join(tmpdir(), `medfex-stt-${randomUUID()}`)
    mkdirSync(workDir, { recursive: true })
    try {
      const rawPath = join(workDir, "dictado.wav")
      writeFileSync(rawPath, bytes)
      const wavPath = await this.normalizeWav(bytes, rawPath, workDir)
      const prepared = await this.preprocess(wavPath, workDir)
      if (prepared.noSpeech) {
        sttLog.info(`stt: ${prepared.vadMode} no encontró voz; devuelvo texto vacío sin llamar al motor`)
        return {
          text: "",
          engine: status.engine,
          vadMode: prepared.vadMode === "silero" ? "silero" : "none",
          denoised: prepared.denoised,
          language,
          model: status.model,
          durationMs: Date.now() - startedAt,
        }
      }
      const text = status.engine === "whispercpp"
        ? await this.transcribeWhisperCpp(status.whisperCpp, prepared.wavPath, language, workDir)
        : await this.transcribeFasterWhisper(status.fasterWhisper.python!, prepared.wavPath, language)
      const result: SttTranscription = {
        text: text.trim(),
        engine: status.engine,
        vadMode: status.engine === "faster-whisper" ? "silero" : prepared.vadMode,
        denoised: prepared.denoised,
        language,
        model: status.model,
        durationMs: Date.now() - startedAt,
      }
      sttLog.info(`stt transcribió chars=${result.text.length} motor=${result.engine} vad=${result.vadMode} denoised=${result.denoised} (${result.durationMs}ms)`)
      return result
    } finally {
      try {
        rmSync(workDir, { recursive: true, force: true })
      } catch (err) {
        sttLog.debug("no se pudo borrar el temporal de STT", errorMessage(err))
      }
    }
  }

  private async normalizeWav(bytes: Buffer, rawPath: string, workDir: string): Promise<string> {
    let wav: WavInfo | undefined
    try {
      wav = parseWav(bytes)
    } catch {
      wav = undefined
    }
    if (wav && wav.sampleRate === TARGET_SAMPLE_RATE && wav.channels === 1 && wav.bitsPerSample === 16) return rawPath
    const ffmpeg = findOnPath(["ffmpeg"])
    if (ffmpeg) {
      const converted = join(workDir, "audio.wav")
      sttLog.info(`stt: convirtiendo audio a WAV 16 kHz mono con ffmpeg (${ffmpeg})`)
      try {
        await exec(ffmpeg, ["-y", "-i", rawPath, "-ar", String(TARGET_SAMPLE_RATE), "-ac", "1", "-c:a", "pcm_s16le", converted], { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 })
      } catch (err) {
        throw badRequest(`El audio dictado no es un WAV válido y ffmpeg no pudo convertirlo (${errorMessage(err)}); graba la nota de nuevo`)
      }
      const convertedBytes = readFileSync(converted)
      const parsed = parseWav(convertedBytes)
      if (parsed.sampleRate !== TARGET_SAMPLE_RATE || parsed.channels !== 1 || parsed.bitsPerSample !== 16) {
        throw badRequest("ffmpeg no produjo un WAV de 16 kHz mono; graba la nota de nuevo")
      }
      return converted
    }
    if (wav) throw badRequest(`El WAV dictado es ${wav.sampleRate} Hz / ${wav.channels} canal(es) / ${wav.bitsPerSample} bits y este motor necesita 16 kHz mono 16 bits; usa el botón de dictado de Medfex`)
    throw badRequest("El audio dictado no es un WAV válido y no hay ffmpeg para convertirlo; graba la nota con el botón de dictado de Medfex")
  }

  private async preprocess(wavPath: string, workDir: string): Promise<{ wavPath: string; vadMode: SttTranscription["vadMode"]; denoised: boolean; noSpeech: boolean }> {
    const python = this.resolvePython()
    const script = this.scriptPath()
    let probe: SttProbe | undefined
    if (python && script) {
      try {
        probe = await this.probe(python)
      } catch (err) {
        sttLog.warn("stt: el probe de Python falló; sigo con recorte por energía", errorMessage(err))
      }
    }
    let current = wavPath
    let vadMode: SttTranscription["vadMode"] = "none"
    let denoised = false
    if (python && script && probe && (probe.sileroVad || (this.config.sttDeepFilter && probe.deepFilterNet))) {
      const outPath = join(workDir, "preprocessado.wav")
      const args = [script, "preprocess", "--input", wavPath, "--output", outPath]
      if (this.config.sttDeepFilter && probe.deepFilterNet) args.push("--denoise")
      try {
        const { stdout } = await exec(python, args, { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 })
        const info = lastJsonLine(stdout)
        denoised = info.denoised === true
        if (isExecutableFile(outPath)) current = outPath
        if (info.vadMode === "silero") {
          vadMode = "silero"
          if (info.speechFound === false) return { wavPath: current, vadMode, denoised, noSpeech: true }
        }
        sttLog.info(`stt preproceso python vad=${info.vadMode ?? "none"} denoised=${denoised} segmentos=${info.segments ?? "?"}`)
      } catch (err) {
        sttLog.warn("stt: el preproceso con Python falló; sigo con el WAV original", errorMessage(err))
      }
    }
    if (vadMode !== "silero") {
      try {
        const buffer = readFileSync(current)
        const wav = parseWav(buffer)
        if (wav.channels === 1 && wav.bitsPerSample === 16) {
          const samples = int16Samples(buffer, wav)
          const range = energyTrimRange(samples, wav.sampleRate)
          if (range.start > 0 || range.end < samples.length) {
            const trimmedPath = join(workDir, "recortado.wav")
            writeFileSync(trimmedPath, encodeWavPcm16(samples.subarray(range.start, range.end), wav.sampleRate))
            current = trimmedPath
            vadMode = "energy"
            sttLog.info(`stt recorte por energía ${range.start}-${range.end} de ${samples.length} muestras`)
          } else {
            vadMode = "energy"
          }
        }
      } catch (err) {
        sttLog.warn("stt: el recorte por energía falló; transcribo el audio tal cual", errorMessage(err))
      }
    }
    return { wavPath: current, vadMode, denoised, noSpeech: false }
  }

  private async transcribeWhisperCpp(engine: SttEngineStatus, wavPath: string, language: string, workDir: string): Promise<string> {
    const bin = engine.bin!
    const model = engine.model!
    const outBase = join(workDir, "transcripcion")
    const threads = Math.max(1, Math.min(4, Number(process.env.MEDFEX_STT_THREADS) || availableParallelism()))
    sttLog.info(`stt whisper.cpp bin=${bin} modelo=${model.split(/[\\/]/).pop()} idioma=${language} hilos=${threads}`)
    try {
      await exec(bin, whisperCppArgs(model, wavPath, language, outBase, threads), { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 })
    } catch (err) {
      const stderr = ((err as { stderr?: string }).stderr ?? "").trim().split(/\r?\n/).slice(-3).join(" / ")
      throw new AppError("STT_ENGINE_FAILED", 502, `whisper.cpp falló al transcribir (${errorMessage(err)}${stderr ? `; ${stderr}` : ""})`)
    }
    const outPath = `${outBase}.txt`
    if (!isExecutableFile(outPath)) throw new AppError("STT_ENGINE_FAILED", 502, "whisper.cpp terminó sin producir la transcripción (.txt)")
    return readFileSync(outPath, "utf8")
  }

  private async transcribeFasterWhisper(python: string, wavPath: string, language: string): Promise<string> {
    const script = this.scriptPath()
    if (!script) throw new AppError("STT_ENGINE_MISSING", 503, "script de voz (medfex_stt.py) no encontrado junto al backend")
    const model = this.config.sttModel ?? "small"
    const downloadRoot = join(this.sttDir(), "models")
    mkdirSync(downloadRoot, { recursive: true })
    sttLog.info(`stt faster-whisper python=${python} modelo=${model} idioma=${language}`)
    let stdout: string
    try {
      stdout = (await exec(python, [script, "transcribe", "--input", wavPath, "--model", model, "--lang", language, "--download-root", downloadRoot], { timeout: 600_000, maxBuffer: 16 * 1024 * 1024 })).stdout
    } catch (err) {
      const stderr = ((err as { stderr?: string }).stderr ?? "").trim().split(/\r?\n/).slice(-3).join(" / ")
      throw new AppError("STT_ENGINE_FAILED", 502, `faster-whisper falló al transcribir (${errorMessage(err)}${stderr ? `; ${stderr}` : ""})`)
    }
    const parsed = lastJsonLine(stdout)
    return typeof parsed.text === "string" ? parsed.text : ""
  }
}
