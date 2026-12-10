# Reglas para agentes en Medfex

- PROHIBIDO poner comentarios en el código del proyecto (TS/TSX/JS/CSS/Rust/JSONC): ni `//`, ni `/* */`, ni JSDoc, ni `///`, ni directivas tipo `eslint-disable`. El código debe entenderse por nombres claros y, cuando haga falta traza de un proceso, con logs vía `createLogger` (frontend: `src/services/logger.ts`; backend: `backend/src/services/logger.ts`). La documentación en Markdown (README, docs, skills) no es código y sí puede llevar texto explicativo.
- Las reglas de campaña (brief como fuente de verdad, borradores, publicación autónoma, cuentas del producto) viven en `.opencode/instructions/AGENTS.md`: síguelas también.
- Hay más agentes trabajando en este repo a la vez: commitea solo tus archivos (nada de `git add -A`), sube cada tarea terminada a `main` y no reescribas código ajeno.
