import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@fontsource/ibm-plex-sans/400.css"
import "@fontsource/ibm-plex-sans/500.css"
import "@fontsource/ibm-plex-sans/600.css"
import "@fontsource/ibm-plex-sans/700.css"
import "@fontsource/ibm-plex-mono/400.css"
import "@fontsource/ibm-plex-mono/500.css"
import "./styles.css"
import App from "./App"
import { createLogger } from "./services/logger"

const mainLog = createLogger("main")
mainLog.info(`arrancando la web`, { mode: import.meta.env.MODE, dev: import.meta.env.DEV, userAgent: navigator.userAgent })
const rootEl = document.getElementById("root")
if (!rootEl) mainLog.error("no existe el elemento #root en index.html")
createRoot(rootEl!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
