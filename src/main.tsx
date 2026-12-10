import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import App from "./App"

// Sin UI por ahora (decisión del proyecto): solo el entrypoint mínimo para que
// Vite/Tauri compilen. El trabajo real esta en /src/services y /backend/src/services.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
