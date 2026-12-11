---
name: Channel Research
description: Cómo investigar, verificar y puntuar canales de promoción para cualquier oferta — app, producto, servicio, perfil freelance o creador, negocio local, curso, inmueble, evento, vacante o algo a medida — con reglas reales de cada sitio y su acceso exacto (sin cuenta, gratis, pago, manual, API). Úsala antes de redactar ningún post.
---

# Channel Research

Objetivo: encontrar dónde está el público de ESTA oferta hoy, no dónde "se suele promocionar una app". Una peluquería de Cali, un fontanero, una tienda de ropa artesanal, un curso de inglés y una API de developers no se promocionan en los mismos sitios: parte siempre de la categoría y del objetivo de la ficha.

## Método
1. Parte de la ficha (Fase 0 de `app-promoter`): categoría (tecnología, negocio local, producto a la venta, freelance, servicios profesionales, educación, creadores, inmuebles, empleo, eventos, a medida), objetivo (clientes, ventas, contratos, reservas, audiencia, registros, empleo, visibilidad local…), público, zona/país, precio si es público.
2. Busca con websearchQueries del tipo (adapta categoría, ciudad e idioma):
   - `best launch platforms for <categoría> 2026` (solo si es un producto digital)
   - `<restaurantes|tiendas|servicios> en <ciudad> directorio` / `<negocio tipo> near me` / Google/Yelp/Bing Places para locales
   - `hire <profesión> freelance platform` / `best freelance marketplace for <oficio>`
   - `<producto> marketplace sell handmade` / marketplaces del nicho (moda, electrónica, digital…)
   - `<tema> subreddit language:es` (y en inglés si el público lo es)
   - `<categoría> directory submit your <tipo>` (directorios SaaS, IA, cursos, podcast, eventos…)
   - `<vacante tipo> job board remote` si el objetivo es contratar; o dónde buscan ese perfil si busca empleo
   - foros/comunidades del nicho (Discord/Slack públicos, Discourse, grupos)
3. Para cada candidato, VERIFICA en su propia web (nunca de memoria) y clasifica su **acceso** en una de estas etiquetas exactas:
   - `sin cuenta`: formulario público o envío de invitado real.
   - `cuenta gratis del producto`: alta con email que la app puede crear con la identidad del brief.
   - `cuenta de la persona`: exige su cuenta/perfil/cobros/verificación de identidad (Fase 2).
   - `pago`: publicar cuesta (o cuesta destacar/puede bloquear en el pago).
   - `manual`: revisión humana o envío por correo/comunidad antes de aparecer.
   - `api`: publicación por API/MCP con credenciales del producto.
   Nunca des por hecho que un sitio admite publicar sin cuenta: compruébalo en su página de submit/FAQ y guarda la URL de reglas.
4. Para cada candidato anota además: ¿Sigue activo? (últimos posts recientes, no abandonado) · Reglas de submit/autopromoción · ¿Antigüedad mínima o moderación previa? · Formato que funciona (ejemplos recientes bien recibidos, enlázalos) · Riesgo de borrado si parece anuncio.
5. Puntúa impacto × probabilidad de aceptación × esfuerzo. Los canales de riesgo alto (HN, Reddit, X, Quora) solo valen con copy excelente y paciente; los directorios evergreen del sector (AlternativeTo, directorios locales, marketplaces del nicho) suelen ser el mejor retorno/esfuerzo inicial. Priorizar lo publicable sin la persona (sin cuenta → cuenta del producto → API) sube la nota, no la sustituye: relevancia primero.

## Lee references/playbooks.md
Contiene notas por canal del catálogo de Medfex (tech, freelance, locales, marketplaces, creadores, empleo, eventos…). Úsalas como hipótesis y verifícalas igualmente.

## Más allá del catálogo
El catálogo es un punto de partida, no el universo. Si el nicho tiene su propio directorio, comunidad, marketplace o listado (por oficio, ciudad, país o tema), encuéntralo con las búsquedas de arriba, verifícalo igual y úsalo. Lo que no encaja en ninguna categoría conocida ("a medida") se promociona igual: busca dónde se reuniría hoy su público aunque no tenga nombre de mercado.

## Vía de publicación por canal (orden de preferencia)
1. **MCP/API del producto**: MCP `publishing` (DEV.to, Hashnode, GitHub Discussions, Reddit, Bluesky) o `social` (X, LinkedIn, Discord, Telegram, Slack…) si hay credenciales de la cuenta del producto; API propia si el canal la ofrece (dev.to/Forem con token).
2. **Navegador** (Playwright) con la cuenta del producto/negocio/perfil creada en la Fase 3.
3. **Computer Use** solo si 1 y 2 no llegan.
Prefiere canales con alta por email (sin OAuth de terceros), sin cuenta o con API con token/app-password. OAuth solo, pago obligatorio o verificación de identidad limitan la autonomía: anótalo en la tabla si aplica. Nunca saltes una autenticación, captcha o verificación: si bloquea, se documenta y se sigue.

## Entrega
Tabla: Canal | Tipo | Audiencia | Formato ganador | Reglas clave (URL) | Acceso (sin cuenta/gratis/persona/pago/manual/API) | Categoría/objetivo que sirve | Riesgo | Esfuerzo.
Recomendación final: 3-6 canales para la primera tanda (mezcla sensata para la categoría: p. ej. para un negocio local, su ficha de Google/Bing + 2 directorios locales + 1 comunidad; para un freelance, 2 marketplaces de su oficio + su portfolio en Contra/Behance/Peerlist) y qué NO tocar todavía y por qué.
