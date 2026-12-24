# DevIA — tu programadora personal en español

Asistente local para convertir instrucciones en español en archivos de aplicaciones y juegos. Funciona en Windows con Ollama y un modelo abierto: no requiere una API de pago ni envía tus conversaciones a un servicio de IA en la nube.

## Requisitos

- Windows 10/11 de 64 bits.
- 8 GB de RAM o más. Con 8 GB, cierra programas pesados mientras genera código.
- Conexión a Internet solo para la instalación inicial y la descarga del modelo.
- Aproximadamente 2 GB libres para el modelo `qwen2.5-coder:3b`.

## Instalación rápida

1. Descarga este repositorio desde GitHub con **Code → Download ZIP** y extrae la carpeta.
2. Abre PowerShell dentro de la carpeta extraída.
3. Ejecuta `.\install.ps1`. Instala Python u Ollama si faltan y descarga el modelo local.
4. Cuando termine, haz doble clic en `start.bat`.
5. Abre [http://127.0.0.1:8765](http://127.0.0.1:8765) en tu navegador.

La primera descarga puede tardar. Si PowerShell bloquea el instalador, ejecútalo desde esa ventana con:

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

## Uso

Escribe qué quieres crear, por ejemplo: “Haz un juego de memoria en HTML, CSS y JavaScript, con diseño para móvil”. DevIA crea los archivos en `Documentos\..\IAProgramadora\proyectos` (en concreto, `%USERPROFILE%\IAProgramadora\proyectos\<nombre-del-proyecto>`). Puedes cambiar el nombre del proyecto en el panel izquierdo.

DevIA puede listar, leer y escribir archivos **solo dentro de la carpeta del proyecto**. No ejecuta comandos, scripts ni los programas que genera; revisa los archivos antes de ejecutarlos y ábrelos con las herramientas apropiadas (por ejemplo, un archivo HTML en el navegador).

## Privacidad, límites y solución de problemas

- La interfaz solo escucha en `127.0.0.1` (tu propio equipo). Ollama también se conecta localmente.
- “Gratis” significa que no pagas por cada consulta ni por una API alojada; tu PC, electricidad e Internet sí tienen coste.
- Un modelo local no sabe todo ni tiene la calidad de los servicios más grandes. Con 8 GB, las respuestas pueden tardar y los proyectos complejos podrían requerir varias instrucciones.
- Si aparece “Ollama no está iniciado”, abre Ollama desde el menú Inicio y vuelve a cargar la página.
- Si el modelo no está instalado, abre PowerShell y ejecuta `ollama pull qwen2.5-coder:3b`.
- Para cerrar DevIA, cierra la ventana de terminal que abrió `start.bat`.

## DevIA Móvil

Cuando GitHub Pages esté activado, la app móvil estará en [GitHub Pages](https://luvssj0-wq.github.io/ia-programadora-local/). Ábrela en Chrome en Android, elige **Descargar modelo e iniciar**, espera la descarga inicial de aproximadamente 400–500 MB y usa el menú de Chrome para instalarla en la pantalla de inicio. Después de guardar el modelo y abrir la app una vez, la inferencia se ejecuta en el teléfono y puede funcionar sin que el PC esté encendido ni conectado.

Esta versión usa un modelo local más pequeño que la versión de PC y ejecuta la inferencia por CPU/WASM; puede ser lenta y menos capaz con tareas complejas. Requiere Chrome actualizado. Los chats y archivos se guardan en el almacenamiento local del navegador; **no se envían a GitHub Pages**. Los proyectos se pueden exportar como ZIP. La primera visita y la descarga del modelo sí requieren Internet.

La app móvil puede importar ZIP de proyectos fuente hasta 20 MB comprimidos / 25 MB descomprimidos y exportar el proyecto actualizado como ZIP. Conserva recursos binarios, pero la IA solo puede leer y editar archivos de texto (hasta 1 MB por archivo); limita el tamaño para evitar agotar la memoria del teléfono. Un APK es un paquete compilado y firmado: esta PWA no lo descompila, recompila ni firma; sube el proyecto fuente y usa Android Studio/Gradle para generar un APK. La búsqueda opcional consulta Stack Overflow; solo envía allí la consulta, no los archivos ni el chat completo, y las respuestas web deben verificarse.

En un proyecto web con `index.html`, el botón **Proyecto APK** descarga un proyecto Android Studio (wrapper WebView) con tus archivos web dentro. Para obtener un APK, descomprime el archivo en una computadora, abre la carpeta `android-app` en Android Studio, espera Gradle Sync y selecciona **Build → Build Bundle(s) / APK(s) → Build APK(s)**. Se produce un APK de depuración para pruebas en `app/build/outputs/apk/debug/`; publicar en Google Play requiere una clave de lanzamiento propia y un proceso de firma aparte. La compilación no ocurre dentro del navegador ni en el teléfono.

Para activar la publicación una vez, abre **Settings → Pages** del repositorio, selecciona **GitHub Actions** como origen en **Build and deployment** y guarda. Después ejecuta **Actions → Publicar DevIA Móvil → Run workflow**.

## Configuración

Puedes cambiar modelo o puerto antes de iniciar el servidor:

```powershell
$env:OLLAMA_MODEL = "qwen2.5-coder:3b"
$env:IA_PORT = "8765"
python server.py
```
