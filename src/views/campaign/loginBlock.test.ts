import { test } from "node:test"
import assert from "node:assert/strict"
import { chatTextUrls, extractUrls, parseChatSegments } from "./loginBlock"

const LOGIN_MESSAGE = [
  "Empiezo por AlternativeTo, que es gratis:",
  "```medfex-login",
  "{\"url\":\"https://alternativeto.net/login/\",\"title\":\"Inicia sesión en AlternativeTo\",\"reason\":\"Necesito tu sesión en AlternativeTo para publicar AnimBit\"}",
  "```",
  "Mientras tanto mira https://anim-bit.vercel.app.",
].join("\n")

test("login: el bloque se separa del texto y la spec se parsea limpia", () => {
  const segments = parseChatSegments(LOGIN_MESSAGE)
  const login = segments.find((s) => s.kind === "login")
  assert.ok(login && login.kind === "login")
  assert.equal(login.spec.url, "https://alternativeto.net/login/")
  assert.equal(login.spec.title, "Inicia sesión en AlternativeTo")
  const text = segments.flatMap((s) => (s.kind === "text" ? [s.text] : [])).join("\n")
  assert.ok(!text.includes("medfex-login"))
  assert.ok(!text.includes("alternativeto.net"))
})

test("login: las urls de las tarjetas no se extraen como enlaces sueltos ni con el JSON pegado", () => {
  assert.deepEqual(chatTextUrls(LOGIN_MESSAGE), ["https://anim-bit.vercel.app"])
  const onlyLogin = "```medfex-login\n{\"url\":\"https://www.producthunt.com/login\",\"title\":\"Inicia sesión en Product Hunt\"}\n```"
  assert.deepEqual(chatTextUrls(onlyLogin), [])
})

test("login: extractUrls corta en comillas, deduplica y quita puntuación final", () => {
  assert.deepEqual(extractUrls("mira \"https://ejemplo.com/a\" y https://ejemplo.com/a."), ["https://ejemplo.com/a"])
  assert.deepEqual(extractUrls("sin enlaces"), [])
})

test("login: la spec por plataforma se normaliza a minúsculas", () => {
  const segments = parseChatSegments("```medfex-login\n{\"platform\":\"Netlify\",\"reason\":\"Necesito tu sesión en Netlify para publicar tu página\"}\n```")
  const login = segments[0]
  assert.ok(login && login.kind === "login")
  assert.equal(login.spec.platform, "netlify")
})
