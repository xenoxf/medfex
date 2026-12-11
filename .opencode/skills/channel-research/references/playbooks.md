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
- **Sin login (Fase 1 cero clics, verificados en su propio submit)**: Share Your Startup (form público, cola ≥7 días), Ignlab Launch (SaaS/AI, revisión humana), SoloLaunch (solo apps hechas con IA), Hype Star (sin cuenta ni tarjeta, badge en tu web y en inglés), la red TheSaaSDir/SaaSLineup/TheDevToolsDir (sin cuenta pero el gratis exige badge dofollow o se retira a los 21 días), MCP.Directory (solo MCP con repo GitHub), Podcast Index (feed RSS público en /add) y Console (pitch devtools por email a hello@console.dev, selección editorial). Son `loginTier=none` en el catálogo: van antes que cualquier cuenta del producto.
- **Bluesky / Mastodon**: cuentas del producto (app-password en Bluesky; alta por email en la instancia Mastodon afín). Publica vía MCP `publishing`/`social` si tienen credenciales, si no navegador.
- **GitHub Discussions**: categoría Announcements del propio repo + posts en repos de la comunidad afín (con respeto a sus reglas). Vía MCP `publishing` con GITHUB_TOKEN.

## X / LinkedIn (social)
- X: build-in-public con proceso real (capturas, errores, números), no anuncio frío.
- LinkedIn: historia del founder orientada a problema de negocio; video corto > texto largo.

## Freelance y servicios profesionales (Contra, Upwork, Freelancer, Workana…)

- El perfil ES el anuncio: servicios concretos, precios o "desde", disponibilidad, habilidades y portfolio real. Un perfil vacío no convierte.
- Contra/Behance/Dribbble/Peerlist: portfolio primero (proyectos con proceso y resultado), servicios y contacto después. Behance/Dribbble premian el caso con historia, no el logo suelto.
- Upwork/Freelancer/PeoplePerHour/Guru/Workana: marketplace de proyectos. La verificación de identidad y, en algunos, pagar por pujar (Connects) pueden bloquear: documéntalo y sigue con otros canales, nunca lo saltes.
- Agencias/proveedores B2B: Clutch, GoodFirms y DesignRush son directorios con reseñas; la ficha pide servicios, equipo y casos. Útil si el objetivo es conseguir clientes B2B, no para un freelance suelto.

## Negocio local (Google Business, Bing Places, Yelp, directorios por ciudad/país)

- La ficha local manda: categoría exacta, dirección/zona, horario, teléfono/enlace, fotos reales del local/producto y reseñas respondidas. Sin ficha en Google no existes en "cerca de mí".
- Google Business y Bing Places exigen la cuenta del negocio y verificación: Fase 2, con la persona. Yelp/Foursquare/Yellow Pages/Hotfrog/Cylex/Brownbook: ficha con la cuenta del negocio (email del brief) cuando el alta básica sea gratuita — verifica el muro de pago antes de seguir.
- Directorios por país/ciudad (PagesJaunes en Francia, YellowPages EE. UU.…): elige el del país/zona del brief, no el genérico global.

## Productos a la venta (Etsy, eBay, Facebook Marketplace, Pinterest…)

- La foto manda: producto real, luz buena, escala visible y la primera imagen sin texto. El título lleva qué es + material/uso, sin humo.
- Etsy/eBay/Facebook Marketplace exigen cuenta de vendedor con cobros e identidad de la persona: Fase 2. Hay cuotas/comisiones: el acceso es de pago aunque abrir la cuenta sea "gratis".
- Pinterest funciona como catálogo descubrible (moda, hogar, comida, belleza, handmade): cuenta del negocio, tableros por colección y enlaces a la tienda.

## Creadores y contenido (YouTube, TikTok, Instagram, podcast, newsletters)

- Promocionar un canal no es subir un anuncio: es dejar contenido encontrable (video/post/episodio) + participar donde está esa audiencia.
- Las cuentas de YouTube/TikTok/Instagram son de la persona: Fase 2 para publicar; el trabajo previo (video, textos, portadas) se deja listo en `resources/`.
- Podcast nuevo: alta en Apple/Spotify desde el RSS (manual). Newsletter nueva: Substack/Medium con el primer post de presentación, no con un "¡suscríbete!" vacío.

## Empleo (Remote OK, We Work Remotely, Wellfound)

- Solo si el objetivo es contratar o dar visibilidad a una vacante: publicar una oferta en Remote OK/We Work Remotely es de pago y revisado.
- Si la persona BUSCA empleo o contratos, estos job boards no son su canal: busca dónde se contrata su perfil (marketplaces freelance, comunidades, LinkedIn personal en Fase 2).

## Eventos (Meetup, Eventbrite, Luma)

- La página del evento necesita qué, cuándo, dónde/enlace, para quién y qué se lleva la persona. Meetup puede pedir plan de pago para organizar; Eventbrite cobra sobre entradas de pago.
- Luma rinde en tech/comunidades. En los tres: sin fecha ni aforo inventados.

## Educación (cursos, tutorías, academias)

- Vende el resultado y el programa, no "35 lecciones": a quién, qué sabrá hacer, duración, formato y precio si es público.
- Udemy es marketplace con cuenta de instructor, cobros y revisión (Fase 2). Para un curso propio, contenido en Medium/Substack/YouTube + comunidades del tema suele convertir antes.

## Directorios de descubrimiento tech (ampliación)

- OpenAlternative: alternativas open-source a SaaS conocidos. Slant: "mejor X para Y" con pros/contras honestos. Ambos evergreen, sin prisa.
