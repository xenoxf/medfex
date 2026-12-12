# Medfex v0.1.0 — primera release pública

Primera release instalable de Medfex para Windows, macOS y Linux. Sin releases anteriores en GitHub: esta es la versión 0.1.0 del repositorio empaquetada para escritorio.

## Qué es Medfex

Una app de escritorio para promocionar cualquier cosa legítima (una app, un producto, un servicio, un perfil freelance o de creador, un negocio local, un curso, un inmueble, un evento, una vacante o algo a medida) con un agente OpenCode embebido: perfila la oferta, investiga canales, redacta textos distintos por canal y publica en autonomía, sin pedir aprobación por borrador.

## Descargas

| Plataforma | Archivo | Notas |
|---|---|---|
| Windows | `Medfex_0.1.0_x64-setup.exe` | Instalador NSIS por usuario |
| Windows | `Medfex_0.1.0_x64_en-US.msi` | Instalador MSI |
| macOS | `Medfex_0.1.0_aarch64.dmg` | Apple Silicon (arm64) |
| macOS | `Medfex_0.1.0-macos-aarch64.app.tar.gz` | La `.app` suelta, por si prefieres descomprimir |
| Linux | `medfex_0.1.0_amd64.deb` | Debian/Ubuntu |
| Linux | `medfex_0.1.0_x86_64.rpm` | Fedora/RHEL |
| Linux | `Medfex_0.1.0_amd64.AppImage` | Portable |

Incluye `SHA256SUMS.txt` con los hashes de todos los archivos.

## Verificación de esta release

Cada plataforma se compila en ejecutores nativos de GitHub Actions, se instala/extrae el paquete generado y se arranca la app instalada antes de publicar (sin salida anticipada ni crash): NSIS y MSI se instalan, se abren y se desinstalan en Windows; en macOS se monta el DMG y se abre la `.app`; en Linux se extraen el `.deb`, el `.rpm` y el AppImage, se comprueban librerías y se abre el binario bajo Xvfb. La fase final comprueba que los siete artefactos existen, no están vacíos, tienen la cabecera correcta y la versión esperada, y vuelve a comprobar que están adjuntos a esta release y descargables.

## Limitaciones conocidas

- **Sin firma de pago todavía.** Windows mostrará SmartScreen («editor desconocido») la primera vez, y macOS avisará de que la app no está notarizada: ábrela con clic derecho → Abrir (o Ajustes → Privacidad y seguridad). En macOS el binario lleva firma ad-hoc.
- **Arquitecturas:** Windows y Linux son x86_64; macOS es Apple Silicon (arm64). Intel en Mac no está cubierto en esta release.
- El paquete es grande porque dentro viaja el worker Node del agente (sin Node instalado en tu máquina, sin servidor escuchando: el worker habla con la app por tuberías IPC locales).
- Linux necesita WebKitGTK 4.1 y GTK 3 en tiempo de ejecución (el `.deb` los declara como dependencias).
