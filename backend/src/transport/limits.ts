export const MAX_BODY_BYTES = 128 * 1024 * 1024
export const MAX_IPC_FRAME_CHARS = 160 * 1024 * 1024

export function megabytesOf(bytes: number): number {
  return Math.round(bytes / (1024 * 1024))
}
