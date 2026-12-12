# Desplegar Medfex en web (MVP sin token)

La web va en Vercel, pero el backend no puede correr en Vercel: es un proceso
siempre encendido, con disco persistente y sesiones en vivo. El backend va en
un servidor aparte siempre activo (Railway, Render o un VPS). Si solo subes
Vercel, la pantalla se verá pero no conectará con nada.

Este documento es para el MVP **sin token** (`MEDFEX_AUTH=none`): rápido y
sencillo para uso personal. Cualquiera que tenga la URL del backend podría
usarlo y gastar tu clave del modelo. No compartas esa URL, y en cuanto sea
público hay que poner token/login delante.

## 1. Uso local sin token (para probar antes)

Dos terminales, sin poner ningún token en la web:

```bash
# Terminal 1: backend en http://127.0.0.1:47631
MEDFEX_AUTH=none pnpm run backend:dev

# Terminal 2: web en http://127.0.0.1:1420
pnpm run dev
```

Abre http://127.0.0.1:1420/ en el navegador. Comprobación rápida del backend
sin token:

```bash
curl http://127.0.0.1:47631/health
# {"ok":true,"service":"medfex-backend","version":"0.1.0","transport":"http"}
```

## 2. Subir primero el backend (Railway, Render o VPS)

Desde el repo `medfex`:

- Build Command:

  ```bash
  pnpm install --frozen-lockfile && pnpm run backend:build
  ```

- Start Command:

  ```bash
  pnpm run backend:start
  ```

- Variables de entorno:

  | Variable | Valor | Para qué |
  |---|---|---|
  | `MEDFEX_TRANSPORT` | `http` | El backend escucha por HTTP (no IPC de escritorio) |
  | `MEDFEX_AUTH` | `none` | MVP sin token |
  | `MEDFEX_BACKEND_HOST` | `0.0.0.0` | Escuchar fuera de la máquina |
  | `MEDFEX_DATA_DIR` | ruta escribible según plataforma (ver Render abajo) | Campañas y base de datos |
  | `OPENROUTER_API_KEY` | tu clave | Conectar el modelo |

  El puerto lo coge solo si la plataforma inyecta `PORT`. En un VPS manual,
  pon también `MEDFEX_BACKEND_PORT=47631` y expón ese puerto solo tras un
  proxy HTTPS de tu elección.

  **En Render (y Railway) no pongas `MEDFEX_BACKEND_PORT`** (bórrala si la
  creaste): esas plataformas inyectan `PORT` (Render usa `10000`) y esperan
  que la app escuche ahí; si fijas `47631`, el despliegue falla con
  «No open ports detected».

  **La ruta de datos en Render:** `/data/medfex` no existe y no es escribible
  (la app no corre como root), y al arrancar fallaba con
  `EACCES: permission denied, mkdir '/data/medfex'`. Opciones:

  - Con disco persistente: crea el disco en Render montado en
    `/opt/render/project/src/data` y pon
    `MEDFEX_DATA_DIR=/opt/render/project/src/data/medfex`.
  - Sin disco (MVP rápido): `MEDFEX_DATA_DIR=/opt/render/project/src/.medfex-data`.
    Ojo: es efímero, las campañas se pierden en cada redeploy/reinicio.
  - Si la ruta no es escribible, la app ya no se cae: usa `/tmp/medfex` y
    avisa en los logs (también efímero).

- Despliega y copia la URL pública del backend, por ejemplo
  `https://tu-backend.example.com` (sin barra final).

## 3. Subir la web en Vercel

- *Add New Project* → importa el repo `medfex`, raíz `./`
- Framework Preset: `Vite`
- Install Command: `pnpm install --frozen-lockfile`
- Build Command: `pnpm run build:frontend`
- Output Directory: `dist`
- En *Environment Variables* (Production) añade solo esta:

  | Variable | Valor |
  |---|---|
  | `VITE_MEDFEX_API_URL` | `https://tu-backend.example.com` (la del paso 2, sin barra final) |

  No pongas `VITE_MEDFEX_TOKEN`: en modo MVP no hay token.

- Pulsa *Deploy* y copia tu URL de Vercel, por ejemplo
  `https://tu-web.vercel.app`.

> Las variables `VITE_*` se incrustan al compilar. Si cambias
> `VITE_MEDFEX_API_URL` después del primer despliegue, en Vercel haz
> *Redeploy* para que entre el cambio.

## 4. Conectar ambos lados

Para que el navegador deje pasar las peticiones de Vercel al backend:

- En el backend añade la variable `MEDFEX_CORS_ORIGINS` con la URL exacta de
  tu web (sin barra final) y vuelve a desplegarlo o reinícialo:

  ```
  MEDFEX_CORS_ORIGINS=https://tu-web.vercel.app
  ```

- Abre `https://tu-web.vercel.app`: deberías ver «Tus campañas» y poder crear
  la primera campaña igual que en local.

## 5. Si algo falla

- **Render: «No open ports detected» y el proceso sale con
  `EACCES: permission denied, mkdir '/data/medfex'`:** borra
  `MEDFEX_BACKEND_PORT` (Render inyecta `PORT=10000`) y cambia
  `MEDFEX_DATA_DIR` por una ruta escribible (disco persistente en
  `/opt/render/project/src/data/medfex`, o `/opt/render/project/src/.medfex-data`
  efímero para el MVP). Después, *Manual Deploy → Deploy latest commit*.
- **La web carga pero no conecta / errores 401:** el backend no está en modo
  `MEDFEX_AUTH=none`, o la web tiene un `VITE_MEDFEX_TOKEN` puesto. Revisa las
  variables de ambos lados y redespliega.
- **Errores CORS en la consola del navegador:** falta o sobra la URL de Vercel
  en `MEDFEX_CORS_ORIGINS` del backend (debe coincidir exacta, sin barra
  final). Reinicia el backend tras cambiarla.
- **Todo bien al principio y al reiniciar se pierden las campañas:** el
  `MEDFEX_DATA_DIR` no está en un disco persistente.
- **La web se ve pero el agente no responde:** falta `OPENROUTER_API_KEY` en
  el backend o el proveedor no tiene crédito/cuota para el modelo fijado.

## 6. Antes de hacerlo público

El modo sin token es solo para MVP personal. Para abrirlo a más gente hace
falta, como mínimo: quitar `MEDFEX_AUTH=none`, poner un token
(`MEDFEX_BACKEND_TOKEN` en el backend y el mismo en `VITE_MEDFEX_TOKEN` en
Vercel) y, mejor, un login propio delante del backend, porque el token de
`VITE_*` queda visible en el JavaScript que se sirve.
