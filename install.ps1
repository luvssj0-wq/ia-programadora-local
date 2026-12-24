$ErrorActionPreference = "Stop"

Write-Host "Instalador de DevIA para Windows" -ForegroundColor Cyan
if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw "No se encontró winget. Instala App Installer desde Microsoft Store y vuelve a intentarlo."
}

if (-not (Get-Command python -ErrorAction SilentlyContinue) -and -not (Get-Command py -ErrorAction SilentlyContinue)) {
    Write-Host "Instalando Python..."
    winget install --id Python.Python.3.12 --exact --accept-package-agreements --accept-source-agreements
}

if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    Write-Host "Instalando Ollama..."
    winget install --id Ollama.Ollama --exact --accept-package-agreements --accept-source-agreements
}

if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    $ollama = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
    if (Test-Path $ollama) { $env:PATH += ";$(Split-Path $ollama)" }
}
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    throw "Ollama se instaló, pero no aparece en PATH. Cierra y vuelve a abrir PowerShell y ejecuta este instalador otra vez."
}

Write-Host "Descargando qwen2.5-coder:3b (aprox. 2 GB)..."
ollama pull qwen2.5-coder:3b
Write-Host ""
Write-Host "Listo. Inicia DevIA con start.bat. Si Windows pide permiso de red, permite solo redes privadas." -ForegroundColor Green
