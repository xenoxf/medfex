import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SttService, encodeWavPcm16, energyTrimRange, parseWav, whisperCppArgs } from "../src/services/stt/SttService.js"
import type { BackendConfig } from "../src/types/config.js"

function tmp() {
  return mkdtempSync(join(tmpdir(), "medfex-stt-test-"))
}

function testConfig(overrides: Partial<BackendConfig>): BackendConfig {
  const dir = tmp()
  return {
    port: 0,
    host: "127.0.0.1",
    token: "test-token",
    dataDir: dir,
    databasePath: join(dir, "test.db"),
    campaignsDir: join(dir, "campaigns"),
    logLevel: "warn",
    autoPermission: true,
    requireApprovalBeforePublish: false,
    sttDir: join(dir, "stt"),
    ...overrides,
  }
}

function toneSamples(seconds: number, amplitude: number, sampleRate = 16000): Int16Array {
  const samples = new Int16Array(Math.round(seconds * sampleRate))
  for (let i = 0; i < samples.length; i++) samples[i] = Math.round(Math.sin(i / 17) * amplitude)
  return samples
}

test("stt: WAV PCM16 roundtrip y rechazo de audio que no es WAV", () => {
  const samples = toneSamples(0.5, 12000)
  const buffer = encodeWavPcm16(samples, 16000)
  const wav = parseWav(buffer)
  assert.equal(wav.sampleRate, 16000)
  assert.equal(wav.channels, 1)
  assert.equal(wav.bitsPerSample, 16)
  assert.equal(wav.dataLength, samples.length * 2)
  assert.throws(() => parseWav(Buffer.from("esto no es un wav, es texto plano")), /WAV válido/)
})

test("stt: el recorte por energía deja fuera el silencio de los extremos", () => {
  const silence = new Int16Array(8000)
  const voice = toneSamples(1, 14000)
  const all = new Int16Array(silence.length + voice.length + silence.length)
  all.set(silence, 0)
  all.set(voice, silence.length)
  all.set(silence, silence.length + voice.length)
  const range = energyTrimRange(all, 16000)
  assert.ok(range.start > 0, `start=${range.start} debería comerse el silencio inicial`)
  assert.ok(range.start <= silence.length, "el recorte no debe comerse la voz")
  assert.ok(range.end >= silence.length + voice.length, "el recorte no debe cortar el final de la voz")
  assert.ok(range.end < all.length, `end=${range.end} debería comerse el silencio final`)
  const quiet = energyTrimRange(new Int16Array(16000), 16000)
  assert.deepEqual(quiet, { start: 0, end: 16000 })
})

test("stt: los argumentos de whisper.cpp fijan idioma, salida .txt y un hilo por núcleo acotado", () => {
  const args = whisperCppArgs("/modelos/ggml-small.bin", "/tmp/dictado.wav", "es", "/tmp/salida", 4)
  assert.deepEqual(args, ["-m", "/modelos/ggml-small.bin", "-f", "/tmp/dictado.wav", "-l", "es", "-np", "-otxt", "-of", "/tmp/salida", "-t", "4", "-nt"])
})

test("stt: sin motor configurado el estado dice available=false y transcribir falla con 503 claro", async () => {
  const service = new SttService(testConfig({
    whisperCppBin: "/no-existe/whisper-cli",
    whisperModel: "/no-existe/ggml-small.bin",
    sttPython: "/no-existe/python",
  }))
  const status = await service.status()
  assert.equal(status.available, false)
  assert.equal(status.engine, null)
  assert.match(status.whisperCpp.detail, /MEDFEX_WHISPER_BIN apunta a \/no-existe\/whisper-cli/)
  const wavBase64 = encodeWavPcm16(toneSamples(0.5, 12000), 16000).toString("base64")
  await assert.rejects(
    service.transcribe({ audioBase64: wavBase64, language: "es" }),
    (err: unknown) => {
      assert.equal((err as { code?: string }).code, "STT_ENGINE_MISSING")
      assert.equal((err as { status?: number }).status, 503)
      return true
    },
  )
})

test("stt: transcribir sin audio es un error 400, no un intento de motor", async () => {
  const service = new SttService(testConfig({}))
  await assert.rejects(service.transcribe({ audioBase64: "   " }), /audioBase64 vacío/)
  await assert.rejects(service.transcribe({ audioBase64: Buffer.from("no-soy-wav").toString("base64") }), /Sin motor de voz local|WAV válido/)
})
