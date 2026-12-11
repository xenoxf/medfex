import { apiRequest } from "./transport"
import { createLogger, errorMessage } from "./logger"
import type { SttStatusDTO, SttTranscriptionDTO } from "../types/backend"

const sttLog = createLogger("stt")
const TARGET_SAMPLE_RATE = 16000

export function dictationCaptureSupported(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined"
}

function encodeWavPcm16(samples: Float32Array, sampleRate: number): Blob {
  const bytesPerSample = 2
  const dataLength = samples.length * bytesPerSample
  const buffer = new ArrayBuffer(44 + dataLength)
  const view = new DataView(buffer)
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  writeText(0, "RIFF")
  view.setUint32(4, 36 + dataLength, true)
  writeText(8, "WAVE")
  writeText(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * bytesPerSample, true)
  view.setUint16(32, bytesPerSample, true)
  view.setUint16(34, 16, true)
  writeText(36, "data")
  view.setUint32(40, dataLength, true)
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]!))
    view.setInt16(44 + i * bytesPerSample, Math.round(clamped * 32767), true)
  }
  return new Blob([buffer], { type: "audio/wav" })
}

async function decodeToMono16k(blob: Blob): Promise<Float32Array> {
  const audioBuffer = await new AudioContext().decodeAudioData(await blob.arrayBuffer())
  if (audioBuffer.sampleRate === TARGET_SAMPLE_RATE && audioBuffer.numberOfChannels === 1) {
    return audioBuffer.getChannelData(0).slice()
  }
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(audioBuffer.duration * TARGET_SAMPLE_RATE)), TARGET_SAMPLE_RATE)
  const source = offline.createBufferSource()
  source.buffer = audioBuffer
  source.connect(offline.destination)
  source.start()
  const rendered = await offline.startRendering()
  return rendered.getChannelData(0).slice()
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ""
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

export class DictationRecorder {
  private recorder: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private chunks: Blob[] = []
  private stopped: Promise<void> | null = null

  async start(): Promise<void> {
    if (!dictationCaptureSupported()) throw new Error("Este webview no da acceso al micrófono (getUserMedia no disponible)")
    sttLog.info("grabando audio para dictado local (MediaRecorder, sin reconocimiento del navegador)")
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    const mimeCandidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", ""]
    const mimeType = mimeCandidates.find((candidate) => candidate === "" || MediaRecorder.isTypeSupported(candidate)) ?? ""
    this.recorder = mimeType ? new MediaRecorder(this.stream, { mimeType }) : new MediaRecorder(this.stream)
    this.chunks = []
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data)
    }
    this.stopped = new Promise<void>((resolve) => {
      this.recorder!.onstop = () => resolve()
    })
    this.recorder.start()
  }

  cancel(): void {
    try {
      if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop()
    } catch (err) {
      sttLog.debug("no se pudo parar la grabación al cancelar el dictado", errorMessage(err))
    }
    this.releaseStream()
  }

  private releaseStream(): void {
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
  }

  async stopAndTranscribe(language = "es"): Promise<string> {
    if (!this.recorder) throw new Error("No hay ninguna grabación en curso para transcribir")
    const recorder = this.recorder
    this.recorder = null
    if (recorder.state !== "inactive") recorder.stop()
    await this.stopped
    this.releaseStream()
    const blob = new Blob(this.chunks, { type: recorder.mimeType || "audio/webm" })
    this.chunks = []
    sttLog.info(`audio grabado bytes=${blob.size} tipo=${blob.type}; lo paso a WAV 16 kHz mono para el motor local`)
    const samples = await decodeToMono16k(blob)
    const wav = encodeWavPcm16(samples, TARGET_SAMPLE_RATE)
    const audioBase64 = bytesToBase64(new Uint8Array(await wav.arrayBuffer()))
    const result = await apiRequest<SttTranscriptionDTO>("/api/stt/transcribe", {
      method: "POST",
      body: { audioBase64, language },
      timeoutMs: 600_000,
    })
    sttLog.info(`transcripción local lista motor=${result.engine} vad=${result.vadMode} denoised=${result.denoised} chars=${result.text.length} (${result.durationMs}ms)`)
    return result.text
  }
}

export const sttService = {
  status: () => apiRequest<SttStatusDTO>("/api/stt/status", { method: "GET", timeoutMs: 30_000 }),
}
