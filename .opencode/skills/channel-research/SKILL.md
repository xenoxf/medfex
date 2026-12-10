---
name: Channel Research
description: Cómo investigar, verificar y puntuar canales de promoción (launch pads, comunidades, foros, directorios) para una app concreta, con reglas anti-spam reales de cada sitio. Úsala antes de redactar ningún post.
---

# Channel Research

Objetivo: encontrar dónde está el público de ESTA app hoy, no dónde "se suele promocionar".

## Método
1. Parte de la ficha (Fase 0 de `app-promoter`): categoría, público, tipo de producto (devtool/SaaS/consumer/IA/OSS), precio, plataforma.
2. Busca con websearchQueries del tipo:
   - `best launch platforms for <categoría> apps 2026`
   - `<competidor directo> product hunt launch`
   - `site:reddit.com <tema> subreddit language:es` (y en inglés si el público lo es)
   - `<categoría> directory submit your tool`
   - foros/comunidades del nicho (Discord/Slack públicos, Discourse, grupos)
3. Para cada candidato, VERIFICA en su propia web (nunca de memoria):
   - ¿Sigue activo? (últimos posts recientes, no abandonado)
   - Reglas de submit/autopromoción (página de reglas o FAQ; guarda la URL)
   - ¿Requiere cuenta? ¿Antigüedad mínima? ¿Es de pago? ¿Modera antes de publicar?
   - Formato que funciona: ejemplos recientes bien recibidos (enlázalos)
   - Riesgo de borrado si el post parece anuncio
4. Puntúa impacto × probabilidad de aceptación × esfuerzo. Los canales de riesgo alto (HN, Reddit, X) solo valen con copy excelente y paciente; los directorios evergreen (AlternativeTo y similares) suelen ser el mejor retorno/esfuerzo inicial.

## Lee references/playbooks.md
Contiene notas por canal del catálogo de Medfex (Product Hunt, Show HN, Indie Hackers, Reddit, dev.to, directorios IA…). Úsalas como hipótesis y verifícalas igualmente.

## Vía de publicación por canal (orden de preferencia)
1. **MCP/API del producto**: MCP `publishing` (DEV.to, Hashnode, GitHub Discussions, Reddit, Bluesky) o `social` (X, LinkedIn, Discord, Telegram, Slack…) si hay credenciales de la cuenta del producto; API propia si el canal la ofrece (dev.to/Forem con token).
2. **Navegador** (Playwright) con la cuenta del producto creada en la Fase 3.
3. **Computer Use** solo si 1 y 2 no llegan.
Prefiere canales con alta por email (sin OAuth de terceros) o API con token/app-password: Product Hunt, Show HN, Indie Hackers, DevHunt, SaaSHub, TinyLaunch, Launching Next, GreatestStartups, SideProjectors, Huzzler, AlternativeTo… OAuth-solo limita la autonomía; anótalo en la tabla si aplica.

## Entrega
Tabla: Canal | Tipo | Audiencia | Formato ganador | Reglas clave (URL) | Cuenta/pago | Riesgo | Esfuerzo.
Recomendación final: 3-6 canales para la primera tanda (mezcla: 1 launch, 1-2 comunidades del nicho, 1-2 directorios evergreen) y qué NO tocar todavía y por qué.
