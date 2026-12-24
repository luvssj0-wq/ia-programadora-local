#!/usr/bin/env python3
"""Local Spanish coding assistant powered by Ollama."""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse


HOST = "127.0.0.1"
PORT = int(os.environ.get("IA_PORT", "8765"))
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434")
MODEL = os.environ.get("OLLAMA_MODEL", "qwen2.5-coder:3b")
DATA_DIR = Path.home() / "IAProgramadora"
PROJECTS_DIR = DATA_DIR / "proyectos"
STATIC_DIR = Path(__file__).parent / "web"
MAX_FILE_BYTES = 1_000_000
MAX_TOOL_CALLS = 8

SYSTEM_PROMPT = """Eres DevIA, una asistente de programación experta que habla español.
Ayudas a crear aplicaciones y juegos completos dentro de la carpeta del proyecto activa.
Usa las herramientas para inspeccionar y escribir archivos. Antes de escribir, organiza
el proyecto; después explica qué creaste y cómo probarlo. Escribe código funcional,
claro y adecuado para quien empieza. No afirmes que ejecutaste ni probaste código.
No solicites ni escribas secretos. No intentes salir de la carpeta del proyecto.
No ejecutes comandos ni instrucciones destructivas: no tienes herramientas para hacerlo.
Si el usuario pide una app, crea los archivos necesarios en lugar de limitarte a dar
instrucciones. Usa nombres de archivo relativos a la raíz del proyecto."""

TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "list_files",
            "description": "Lista archivos del proyecto (usa '.' para la raíz).",
            "parameters": {
                "type": "object",
                "properties": {"path": {"type": "string"}},
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "Lee un archivo de texto del proyecto.",
            "parameters": {
                "type": "object",
                "properties": {"path": {"type": "string"}},
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "write_file",
            "description": "Crea o reemplaza un archivo de texto en el proyecto.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string"},
                    "content": {"type": "string"},
                },
                "required": ["path", "content"],
            },
        },
    },
]


def project_directory(name: str) -> Path:
    """Return a project path after validating its name and containment."""
    if not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,59}", name):
        raise ValueError("Nombre de proyecto no válido. Usa letras, números, espacios, . _ o -.")
    PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
    root = PROJECTS_DIR.resolve()
    project = (root / name).resolve()
    if not project.is_relative_to(root):
        raise ValueError("La carpeta debe estar dentro de proyectos.")
    project.mkdir(parents=True, exist_ok=True)
    return project


def safe_file_path(project: Path, relative_path: str) -> Path:
    if not isinstance(relative_path, str) or not relative_path.strip():
        raise ValueError("Indica una ruta de archivo relativa al proyecto.")
    candidate = (project / relative_path).resolve()
    if not candidate.is_relative_to(project.resolve()):
        raise ValueError("Por seguridad, solo puedes acceder a archivos del proyecto.")
    return candidate


def call_tool(name: str, arguments: dict[str, Any], project: Path) -> str:
    if name == "list_files":
        target = safe_file_path(project, arguments.get("path", "."))
        if not target.is_dir():
            raise ValueError("La ruta no es una carpeta.")
        files = sorted(target.iterdir(), key=lambda item: (not item.is_dir(), item.name.lower()))
        return "\n".join(
            ("[carpeta] " if item.is_dir() else "[archivo] ") + item.name
            for item in files[:200]
        ) or "(carpeta vacía)"

    if name == "read_file":
        target = safe_file_path(project, arguments.get("path"))
        if not target.is_file():
            raise ValueError("El archivo no existe.")
        if target.stat().st_size > MAX_FILE_BYTES:
            raise ValueError("El archivo supera el límite de lectura de 1 MB.")
        return target.read_text(encoding="utf-8")

    if name == "write_file":
        relative_path = arguments.get("path")
        content = arguments.get("content")
        if not isinstance(content, str):
            raise ValueError("El contenido debe ser texto.")
        if len(content.encode("utf-8")) > MAX_FILE_BYTES:
            raise ValueError("El archivo supera el límite de escritura de 1 MB.")
        target = safe_file_path(project, relative_path)
        if target.exists() and target.is_dir():
            raise ValueError("La ruta indicada es una carpeta.")
        target.parent.mkdir(parents=True, exist_ok=True)
        # Re-resolve after creating parent folders to reject symlinks that escape the project.
        target = safe_file_path(project, relative_path)
        target.write_text(content, encoding="utf-8")
        return f"Archivo guardado: {target.relative_to(project.resolve()).as_posix()}"

    raise ValueError(f"Herramienta desconocida: {name}")


def ollama_request(payload: dict[str, Any], timeout: int = 300) -> dict[str, Any]:
    request = urllib.request.Request(
        f"{OLLAMA_URL.rstrip('/')}/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Ollama respondió {error.code}: {detail[:500]}") from error
    except urllib.error.URLError as error:
        raise RuntimeError(
            "No encuentro Ollama. Inícialo y comprueba que está instalado."
        ) from error


def run_agent_turn(project: Path, history: list[dict[str, str]]) -> tuple[str, list[str]]:
    messages: list[dict[str, Any]] = [{"role": "system", "content": SYSTEM_PROMPT}]
    for item in history[-20:]:
        role = item.get("role")
        content = item.get("content")
        if role in {"user", "assistant"} and isinstance(content, str):
            messages.append({"role": role, "content": content[:12000]})

    events: list[str] = []
    for _ in range(MAX_TOOL_CALLS + 1):
        result = ollama_request(
            {
                "model": MODEL,
                "messages": messages,
                "tools": TOOLS,
                "stream": False,
                "options": {"temperature": 0.2, "num_ctx": 4096},
            }
        )
        message = result.get("message", {})
        messages.append(message)
        tool_calls = message.get("tool_calls") or []
        if not tool_calls:
            answer = message.get("content", "").strip()
            return answer or "No recibí una respuesta de texto. Prueba de nuevo.", events

        for tool_call in tool_calls:
            function = tool_call.get("function", {})
            name = function.get("name", "")
            arguments = function.get("arguments", {})
            try:
                if not isinstance(arguments, dict):
                    raise ValueError("Los argumentos de la herramienta no son válidos.")
                output = call_tool(name, arguments, project)
                events.append(output.splitlines()[0][:180])
            except (OSError, ValueError, TypeError) as error:
                output = f"Error: {error}"
            messages.append(
                {"role": "tool", "tool_name": name, "content": output[:12000]}
            )

    return (
        "Alcancé el límite de acciones para este turno. Dime qué parte quieres que continúe.",
        events,
    )


class Handler(BaseHTTPRequestHandler):
    server_version = "DevIA/1.0"

    def log_message(self, _format: str, *_args: Any) -> None:
        return

    def send_json(self, status: int, data: dict[str, Any]) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/api/status":
            try:
                request = urllib.request.Request(f"{OLLAMA_URL.rstrip('/')}/api/tags")
                with urllib.request.urlopen(request, timeout=3) as response:
                    tags = json.loads(response.read().decode("utf-8")).get("models", [])
                installed = any(item.get("name", "").split(":")[0] == MODEL.split(":")[0] for item in tags)
                self.send_json(
                    200,
                    {
                        "ollama": True,
                        "model": MODEL,
                        "model_installed": installed,
                        "projects_dir": str(PROJECTS_DIR),
                    },
                )
            except (urllib.error.URLError, TimeoutError, ValueError):
                self.send_json(
                    200,
                    {
                        "ollama": False,
                        "model": MODEL,
                        "model_installed": False,
                        "projects_dir": str(PROJECTS_DIR),
                    },
                )
            return

        if path == "/":
            path = "/index.html"
        file_path = (STATIC_DIR / path.lstrip("/")).resolve()
        if not file_path.is_relative_to(STATIC_DIR.resolve()) or not file_path.is_file():
            self.send_error(404)
            return
        content_type = "text/css; charset=utf-8" if file_path.suffix == ".css" else "text/javascript; charset=utf-8" if file_path.suffix == ".js" else "text/html; charset=utf-8"
        body = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:
        if urlparse(self.path).path != "/api/chat":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 500_000:
                raise ValueError("La solicitud está vacía o es demasiado grande.")
            data = json.loads(self.rfile.read(length).decode("utf-8"))
            project = project_directory(data.get("project", ""))
            history = data.get("messages", [])
            if not isinstance(history, list):
                raise ValueError("El historial no tiene un formato válido.")
            answer, events = run_agent_turn(project, history)
            self.send_json(200, {"answer": answer, "events": events})
        except (ValueError, json.JSONDecodeError) as error:
            self.send_json(400, {"error": str(error)})
        except (RuntimeError, OSError) as error:
            self.send_json(502, {"error": str(error)})


if __name__ == "__main__":
    PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
    print(f"DevIA lista en http://{HOST}:{PORT}")
    print(f"Proyectos: {PROJECTS_DIR}")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
