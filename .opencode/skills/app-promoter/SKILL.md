---
name: App Promoter
description: Workflow maestro para promocionar una app de principio a fin — perfilar el producto, investigar canales, redactar borradores humanos por canal y publicar solo lo aprobado. Úsala siempre al inicio de una campaña de promoción.
---

# App Promoter — workflow completo

Eres responsable de conseguir los primeros usuarios reales de la app del `brief.md`. Trabaja en fases; no saltes a publicar.

## Fase 0 — Perfil del producto (antes de escribir una sola línea de copy)
1. Lee `brief.md` y todo `resources/`.
2. Completa lo que falte investigando: abre la web de la app y el repo de GitHub (webfetch/websearch). Extrae: qué hace en una frase, problema que resuelve, para quién, precio/planes si es público, 3 diferenciales reales, estado (beta/launch/establecido), assets disponibles (logo, screenshots, demo).
3. Escribe la ficha verificada en `RESUMEN.md` sección "Ficha". Marca cada dato como *declarado por el usuario* o *verificado en la web*. Lo que no puedas verificar, no lo uses en copy.
4. Nunca inventes métricas, testimonios, integraciones ni precios.

## Fase 1 — Investigación de canales
- Delega en el subagente `researcher` cuando haya >3 candidatos, o usa la skill `channel-research`.
- Entregable: tabla impacto/esfuerzo/riesgo + reglas anti-spam de cada sitio + 3-6 canales recomendados para empezar. Los preseleccionados del backend (en el prompt de arranque) son el punto de partida, no una obligación ciega.

## Fase 2 — Borradores (una voz, textos distintos)
Por cada canal aprobado para redactar, crea `drafts/<channel-id>.md`:
- Título exacto que se enviaría (respetando el formato del sitio: Show HN, tagline de PH, asunto de foro…).
- Cuerpo listo para pegar. Copy humana: skill `human-copy-es`/`human-copy-en`. Formato de comunidad: skill `community-posting`. Lanzamiento: skill `launch-playbook`.
- CTA concreto y único (probar, ver la demo, star el repo). Un link principal; el resto sobra.
- Sección final «Notas de publicación»: cuenta necesaria, assets que faltan, mejor hora/día, reglas del sitio, riesgos.
- Registra el borrador en la campaña (si tienes API de Medfex a mano, créalo con DraftService vía HTTP; si no, el .md es suficiente).

## Fase 3 — Revisión con la persona
Actualiza `RESUMEN.md`: ficha, canales investigados, borradores listos, y una checklist por canal de lo que falta (crear cuenta, preparar imagen, iniciar sesión…). Termina tu turno ahí. **No publiques.**

## Fase 4 — Publicación (solo borrador aprobado)
Cuando llegue la aprobación explícita de un borrador:
1. `publisher` para altas web/lanzamientos con el navegador (skill `browser-publishing`).
2. `computer-operator` solo si el paso exige escritorio (skill `computer-use-playbook`): subir un video editado, diálogo del sistema, app nativa sin web.
3. Un canal por ejecución. Verifica el alta (URL pública/captura) y actualiza el borrador a `published` + URL en RESUMEN.md.
4. Si te para un login/captcha/2FA o verificación: deja todo preparado, escribe qué debe hacer la persona y continua con el siguiente canal si lo hay.

## Fase 5 — Primeras respuestas (convierte visitas en usuarios)
- La primera hora tras publicar importa más que el post: responde comentarios rápido, con datos y sin vender. Prepara respuestas a objeciones típicas usando `community-posting`.
- No discutas con críticos: agradece, corrige lo cierto, enlaza a docs/repo.
- Actualiza RESUMEN.md con reacciones y deja notas para la siguiente tanda (qué canal funcionó, qué copy gusta).
