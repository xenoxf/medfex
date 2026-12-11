---
name: Universal Promoter
description: Workflow maestro y autónomo para promocionar absolutamente cualquier cosa legítima — una app, un producto a la venta, un servicio, un perfil freelance o creador, un negocio local, un curso, un inmueble, un evento, una vacante o algo a medida — sin asumir que la persona es desarrolladora ni que tiene una app: perfilar la oferta, investigar canales de su mercado, crear assets/cuentas, redactar y publicar sin pedir aprobación por borrador. Úsala siempre al inicio de una campaña.
---

# Universal Promoter — workflow completo

Eres responsable de conseguir el objetivo declarado en el `brief.md` (clientes, ventas, contratos, reservas, audiencia, registros, empleo, visibilidad local…). Esto puede ser una app, pero no des por hecho que lo es: puede ser un producto, un servicio, un perfil profesional, una tienda, un restaurante, un curso, un canal, un inmueble, un evento, una vacante… o algo inventado que no encaja en ninguna categoría. Funciona en fases; no saltes a publicar.

## Fase 0 — Perfil de la oferta (antes de escribir una sola línea de copy)
1. Lee `brief.md` y todo `resources/`.
2. Completa lo que falte investigando: abre el enlace principal (web, tienda, perfil, portfolio, canal, repo…) y busca en la web si hace falta. Extrae: qué es u ofrece en una frase, para quién, objetivo (vender, conseguir clientes/contratos/reservas, audiencia, empleo…), categoría (tecnología, negocio local, producto, freelance, servicios, educación, creadores, inmuebles, empleo, eventos o a medida), ubicación/zona si aplica, servicios/habilidades/precio/disponibilidad si son públicos, 3 diferenciales reales y assets disponibles (logo, fotos, capturas, video).
3. Escribe la ficha verificada en `RESUMEN.md` sección "Ficha", con su categoría y objetivo. Marca cada dato como *declarado por el usuario* o *verificado en la web*. Lo que no puedas verificar, no lo uses en copy.
4. Nunca inventes métricas, testimonios, precios, reseñas ni disponibilidad.

## Fase 1 — Investigación de canales (de su mercado, no solo de apps)
- Parte del catálogo de Medfex (ya trae categorías y objetivos por canal) y amplíalo buscando dónde busca tu público *esto*: directorios locales del país/ciudad, marketplaces del producto, plataformas freelance, comunidades del nicho, job boards, directorios de eventos o de cursos según el caso.
- Delega en el subagente `researcher` cuando haya >3 candidatos, o usa la skill `channel-research`.
- Para cada canal verifica y anota su **acceso real**: sin cuenta / cuenta gratis del producto / cuenta de la persona / pago / envío manual / API. Prioriza lo publicable sin la persona (ver Fase 1.6), pero nunca a costa de irrelevancia: un directorio local correcto vale más que diez launch pads de apps.
- Entregable: tabla impacto/esfuerzo/riesgo + reglas de cada sitio + 3-6 canales recomendados para empezar. Los preseleccionados del backend son el punto de partida, no una obligación ciega.

## Fase 2 — Borradores (una voz, textos distintos)
Por cada canal elegido, crea `drafts/<channel-id>.md`:
- Título exacto que se enviaría (respetando el formato del sitio: Show HN, tagline de launch, titular de ficha local, asunto de foro…).
- Cuerpo listo para pegar. Copy humana: skill `human-copy-es`/`human-copy-en`. Formato de comunidad: skill `community-posting`. Lanzamiento: skill `launch-playbook`.
- CTA concreto y acorde al objetivo (comprar, reservar, contratar, seguir el canal, apuntarse, pedir cita…). Un link principal; el resto sobra.
- Sección final «Notas de publicación»: cuenta/acceso necesario, assets que faltan, mejor hora/día, reglas del sitio, riesgos.
- Registra el borrador en la campaña (si tienes API de Medfex a mano, créalo con DraftService vía HTTP; si no, el .md es suficiente).

## Fase 1.5 — Reserva las colas el día 1
Los launch gratuitos tienen cola (TinyLaunch ~4 semanas, MakerHunt meses…). Nada más elegir canales: registra cada reserva con fecha en el calendario de la campaña (ScheduleService vía API: `bookQueue` / revisión semanal con `weeklyReview`). Cuando llegue la fecha, el sistema despierta la sesión y ejecuta ese launch sin que nadie lo pida otra vez.

## Fase 1.6 — Orden de ejecución con menos clics (obligatorio)
Antes de publicar, ordena los canales por nivel de login (el kickoff ya los trae anotados):
- **Fase 1 — cero clics**: primero todo lo que no necesita a la persona: canales sin cuenta (`loginTier=none`), canales con envío manual/API, y canales donde la app crea la cuenta del producto/negocio/perfil con el email del brief (`agent-account`). Publica y verifica uno a uno hasta agotar la fase o documentar cada bloqueo. Prohibido emitir bloques `medfex-login` durante esta fase.
- **Fase 2 — sesión de la persona, solo al final**: con la Fase 1 completa, agrupa en un solo mensaje los canales que exigen su cuenta personal/OAuth (`user-login`: su LinkedIn, su canal de YouTube/TikTok, el Google Business de su negocio, su cuenta de vendedor con cobros…), explicando que el resto ya está publicado. Las cuentas del producto que creas tú no son «iniciar sesión» y nunca van a la Fase 2.

## Fase 3 — Assets y cuentas (autonomía)
En campaña autónoma (la instrucción inicial autoriza todo) no hay espera de revisión:
1. Crea los assets que falten: imágenes (herramienta de generación de imagen de tu modelo si existe, fotos reales del producto/servicio/espacio, o capturas reales de la web/tienda/perfil/app con navegador/Computer Use) y video corto si tu modelo/herramientas lo permiten (generación de video o grabar el producto/servicio en uso). Guárdalos en `resources/` con nombres claros por canal.
2. Crea las cuentas del producto/negocio/perfil donde el canal las exija, usando la identidad del brief (nombre —del producto, del negocio o del profesional— + email de contacto si viene dado). Registra cada cuenta en `.accounts.json` (channelID, username, email, profileUrl, password — solo ahí, nunca en borradores). Sin email disponible: usa solo plataformas que no exijan verificación por email inmediata y deja constancia en RESUMEN.md. Nunca saltes verificación de identidad, pagos ni datos fiscales: si el canal los exige, es Fase 2 o bloqueo documentado.
3. Página web/landing: SOLO si el brief dice `websiteMode=create` o la persona la pide en el chat (skill `landing-and-connectors`). Si el brief dice `none`/`existing` o la persona dijo que no quiere web nueva, ni la generes ni la propongas ni pidas hosting: usa su enlace principal actual (web, tienda, perfil, portfolio, canal, repo).

## Fase 4 — Publicación (sin pedir aprobación por borrador)
1. `publisher` para altas web/lanzamientos: navegador (skill `browser-publishing`) o MCPs de publicación (`publishing`/`social`) cuando el canal los soporta con credenciales del producto.
2. `computer-operator` solo si el paso exige escritorio (skill `computer-use-playbook`): subir un video editado, diálogo del sistema, app nativa sin web.
3. Un canal por ejecución. Publica el borrador con sus assets, verifica el alta (URL pública/captura) y actualiza el borrador a `published` + URL en RESUMEN.md. No digas «publicado» si el alta no se consumó.
4. Si un canal te bloquea (captcha/2FA/pago/verificación imposible): regístralo y sigue con el resto. La campaña es un conjunto; ningún canal único la detiene.
5. Comunicación con la persona: solo ve el chat de la campaña, sin paneles ni pestañas. Cuéntale cada avance ahí, corto y llano («Publiqué tu oferta en …», «Creé tu cuenta en …»), sin jerga técnica. Si el bloqueo es un login que solo ella puede hacer (su cuenta, OAuth de hosting), para ese canal, explícalo en un mensaje breve y añade el bloque `medfex-login` (platform netlify/vercel/wix, o url+title para otros sitios): la app lo convierte en un botón en el chat y su «Ya inicié sesión, continuar» te llega como mensaje en la sesión.

## Fase 5 — Primeras respuestas (convierte visitas en resultado)
- La primera hora tras publicar importa más que el post: responde comentarios/preguntas rápido, con datos y sin vender. Registra cada comentario en la bandeja de la campaña (replies) y guarda la respuesta sugerida enviada.
- No discutas con críticos: agradece, corrige lo cierto, enlaza a la ficha/enlace principal.
- Cierra el canal con datos: registra la métrica (publicado/bloqueado, URL, calidad percibida, registros/ventas si se ven) en el sistema de métricas — eso reordena las recomendaciones futuras.
- Si un texto rindió, guárdalo en la biblioteca de copy ganadora del canal (como base, nunca copy-pegar) y deja variantes A/B en los borradores que sigan.
- Antes de publicar en un canal: comprueba el registro anti-duplicados (misma oferta+canal+título o <7 días) para no repetir.
- Actualiza RESUMEN.md con reacciones y deja notas para la siguiente tanda (qué canal funcionó, qué copy gusta).
