# Playbooks por canal (hipótesis a verificar en vivo, no verdades eternas)

## Product Hunt
- Tagline ≤60 caracteres, beneficio no feature. Galería: primera imagen = resultado, no logo.
- Primer comentario del maker: historia real (problema, qué construiste, qué falta), links a demo/video.
- Publicar mar-jue 00:01 PT históricamente rinde mejor. Avisar a tu lista el mismo día, sin pedir votos de forma spam.
- Categorías y topics precisos pesan en el ranking inicial.

## Hacker News (Show HN)
- Título: `Show HN: <qué es> – <diferencial en lenguaje llano>`. URL funcional sin registro previo.
- El texto debe funcionar sin la web: qué hace, por qué existe, cómo está hecho. Nada de marketing.
- Comenta rápido y técnico. Si el producto es consumer/moda, HN no es tu sitio.

## Indie Hackers
- Gana el progreso con números: "lancé X, esto aprendí, estos son mis primeros 10 usuarios".
- Posts cortos, honestos, con capturas reales. La comunidad premia constancia semanal.

## Reddit
- Cada subreddit manda: lee reglas y posts top del mes. Aporta en 2-3 hilos antes de enlazar nada.
- Formato ganador: problema concreto + cómo lo resolviste + link al final, natural.
- Nunca el mismo texto en varios subs el mismo día; variación real, no sinónimos.

## DEV.to / Hashnode
- Artículo: el problema, el cómo (con código/capturas), demo embebida, CTA al final.
- Mismo tema en ambos = texto reescrito, no duplicado exacto (SEO y lectores lo notan).
- Tiene API (Forem) con token del usuario: vía `api` si el usuario la aporta.

## Directorios evergreen (AlternativeTo y afines)
- Alta como alternativa a productos que la gente ya busca. Tags precisas valen más que la descripción larga.
- Directorios IA (Futurepedia, There's An AI For That): categoría + logo + 1 línea; algunos cobran por destacar, el alta básica suele ser gratuita.

## DevHunt / SaaSHub (catálogo extendido)
- **DevHunt**: solo devtools (API/CLI/SDK/MCP). Listing gratuito; envia ya el repo + demo.
- **SaaSHub**: directorio evergreen comparable "alternativas a X"; alta con email y a esperar review. Ideal SaaS con competidores buscados.
- **TinyLaunch / Launching Next / GreatestStartups / MakerHunt / SideProjectors / Huzzler / Twelve Tools**: launch boards y directorios con cola gratuita (de días a meses). Estrategia: inscribir en TODAS las que apliquen el día 1 (quedan en cola y caen solas en semanas), y reservar Product Hunt para cuando ya tengas algo de tracción. URLs en el catálogo del backend (ChannelCatalogService).
- **Bluesky / Mastodon**: cuentas del producto (app-password en Bluesky; alta por email en la instancia Mastodon afín). Publica vía MCP `publishing`/`social` si tienen credenciales, si no navegador.
- **GitHub Discussions**: categoría Announcements del propio repo + posts en repos de la comunidad afín (con respeto a sus reglas). Vía MCP `publishing` con GITHUB_TOKEN.

## X / LinkedIn (social)
- X: build-in-public con proceso real (capturas, errores, números), no anuncio frío.
- LinkedIn: historia del founder orientada a problema de negocio; video corto > texto largo.
