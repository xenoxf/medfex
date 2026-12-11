---
name: Landing and Connectors
description: Generar la landing de la oferta y publicarla en una plataforma completa (Netlify/Vercel/Wix) eligiendo la vía correcta — Computer Use primero, MCP oficial conectado después, sesión iniciada por el usuario al final. Úsala SOLO cuando la persona pidió expresamente crear una página nueva (websiteMode=create en el brief o petición explícita en el chat); nunca por iniciativa propia.
---

# Landing and Connectors

> **Guarda obligatoria — respétala antes que cualquier otra cosa de esta skill:** esta skill solo se usa si el brief dice `websiteMode=create` o la persona pidió en el chat crear una web nueva. Si el brief dice `websiteMode=none` o `websiteMode=existing`, o la persona dijo en cualquier momento «no crees un sitio web / no quiero web nueva / usa mi enlace»: NO generes ninguna landing, NO la publiques en Netlify/Vercel/Wix, NO emitas el bloque `medfex-login` para un hosting y ni siquiera propongas crearla. Usa el enlace principal que ya tenga la oferta (web, tienda, perfil, portfolio, canal o repo) como enlace de los posts y sigue con el resto de la campaña. Insistir con la web cuando la persona ya dijo que no es un fallo grave de la campaña.

Cuando sí toca crearla: una landing en un VPS vacío no promociona nada: la oferta necesita una URL pública creíble (con su dominio de plataforma) antes de los posts. Se publica en plataformas completas con MCP oficial: **Netlify** (`https://mcp.netlify.com/mcp`), **Vercel** (`https://mcp.vercel.com`) o **Wix** (`https://mcp.wix.com/mcp`).

## Orden de vías (política del producto)
1. **Computer Use / navegador** — si tu modelo maneja bien el escritorio/navegador en esta tarea, entra tú: crea la cuenta del producto (identidad del brief) o usa la sesión existente, sube `landing/` y despliega. Es la vía por defecto.
2. **MCP oficial conectado** — si el servidor MCP de la plataforma está conectado en el workspace, despliega con sus tools (más fiable que clics cuando hay OAuth serio de por medio).
3. **Sesión del usuario (tarjeta de login en el chat)** — la persona solo usa el chat de la campaña: le pides sesión con el bloque `medfex-login` (ver orden de vías abajo) y ella pulsa «Ya inicié sesión, continuar» en la propia tarjeta; recibes ese aviso en la sesión y continúas. Esta vía es para cuando la plataforma exige seguridad extra o tu Computer Use no llega al 100% en esa pantalla.

Si `computerUseReliable` es bajo para esta tarea, invierte: MCP conectado primero, sesión del usuario después, Computer Use al final.

## Procedimiento
1. Genera la landing en `landing/index.html` (el backend puede generarla con la ficha: nombre, tagline, CTA al producto/repo, recursos). Revisa el copy con la skill de copy que aplique; nada de datos inventados.
2. Elige plataforma según el brief y las credenciales disponibles: Netlify (deploy simple + URL inmediata), Vercel (si hay repo/proyecto), Wix (si el usuario ya usa Wix o quiere editor visual).
3. Ejecuta la vía que toca (arriba). Con MCP: crea proyecto/sitio → sube `landing/` → verifica URL. Con navegador: cuenta del producto → import/drop de la carpeta o zip → publish → captura de verificación.
4. Registra la URL pública en `landing/landing.json` (status live), en RESUMEN.md y úsala como link principal en los borradores de canales (mejor que un repo o perfil pelado en launches comerciales).
5. Si te bloquea un login que no es tuyo, un captcha o un pago: deja la carpeta lista, escribe en RESUMEN.md el motivo y, en el chat, un mensaje llano explicando para qué necesitas la sesión seguido de este bloque exacto (la app lo convierte en un botón de login en la propia conversación; la persona avisa desde ahí al terminar):

```medfex-login
{"platform":"netlify","reason":"Necesito tu sesión en Netlify para publicar tu página"}
```

Para Vercel/Wix cambia `platform`. Luego sigue con el resto de la campaña y espera su aviso para este canal.
