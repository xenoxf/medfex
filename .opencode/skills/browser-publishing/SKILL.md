---
name: Browser Publishing
description: Publicar un borrador aprobado en un sitio web con el navegador (MCP Playwright) — headed, snapshot->rellenar->verificar, parar en login/captcha/2FA. Úsala en cada alta vía browser.
---

# Browser Publishing (Playwright MCP)

Precondición: tienes un encargo de la campaña (autónoma: la instrucción inicial autoriza publicar; o borrador aprobado explícitamente). Sin encargo, no abras el submit de nada.

## Flujo por publicación
1. Lee el borrador `drafts/<channel-id>.md`. Abre la URL de submit del canal en una pestaña nueva (navegador headed: la persona debe poder ver qué haces).
2. Snapshot de la página. Localiza campos por su etiqueta/rol, nunca por coordenadas a ciegas.
3. Rellena EXACTAMENTE el título y el cuerpo aprobados. Si un campo impone límites (caracteres, formato), adáptalo solo en lo mecánico (recortar respetando el sentido) y deja nota de ello.
4. Sube los assets indicados (logo, capturas) desde `resources/`. Verifica que el sitio aceptó cada archivo (miniatura o nombre visible).
5. Captura de verificación ANTES del submit: revisa título, cuerpo, link y assets en la captura.
6. Submit: con auto-permiso no habrá prompt de permiso. Tu puerta es el encargo de campaña, no el prompt: no hagas submit de nada fuera del encargo, aunque puedas técnicamente.
7. Si falta cuenta: créala como cuenta del producto/negocio/perfil (identidad del brief), completa el perfil básico (nombre, tagline, link, avatar/logo de resources/ o generado; servicios, zona y disponibilidad si el sitio es una ficha) y registra las credenciales en `.accounts.json` antes de seguir. Si el alta exige verificar un email o una identidad que no controlas, para en este canal y regístralo.
7. Tras el envío, snapshot/captura nueva: confirma que el post existe (URL pública visible). Actualiza el borrador a `published` con su URL y anótalo en RESUMEN.md.

## STOP — paras y avisas (sin insistir en bucle)
- Sin sesión iniciada y el login no es tuyo: nunca escribas credenciales. Deja el borrador listo, escribe en RESUMEN.md "pendiente de que inicies sesión en X" y, en el chat de la campaña, un mensaje breve y llano explicando para qué la necesitas seguido de este bloque exacto (la app lo convierte en un botón de login en el propio chat; la persona pulsa «Ya inicié sesión, continuar» al terminar y recibes su aviso en la sesión):

```medfex-login
{"platform":"netlify","url":"https://…/login","title":"Inicia sesión en X","reason":"Necesito tu sesión en X para publicar tu oferta"}
```

Usa `platform` solo para netlify/vercel/wix; para otros sitios pon `url` y `title`. Nunca la mandes a otra pantalla o ajuste: la persona solo ve el chat.
- Captcha, 2FA, verificación por email/teléfono/identidad, pago obligatorio no previsto o datos fiscales/de cobro.
- El sitio reescribe tu texto, añade publicidad engañosa o muestra un error incoherente.
- El formulario pide datos que no están en brief.md (precio, categoría forzada falsa…).

## Higiene
- Una pestaña/sitio por tarea; no abras el submit de otro canal "de paso".
- Si el MCP de Playwright falla al arrancar, anota el error exacto (suele ser falta de browsers: `npx playwright install chromium`) y sugiere a la persona instalarlo o usar Computer Use como alternativa.
- Nunca subas archivos que no estén en el borrador aprobado. Nunca aceptes cookies de marketing en nombre del usuario más allá de lo necesario para continuar.
