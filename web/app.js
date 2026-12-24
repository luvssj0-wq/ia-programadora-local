const messagesElement = document.querySelector("#messages");
const form = document.querySelector("#composer");
const promptInput = document.querySelector("#prompt");
const sendButton = document.querySelector("#send");
const projectInput = document.querySelector("#project");
const statusElement = document.querySelector("#status");
const activityElement = document.querySelector("#activity");
const projectsPath = document.querySelector("#projects-path");

let conversation = [];
let busy = false;

function addMessage(role, text) {
  const welcome = messagesElement.querySelector(".welcome");
  if (welcome) welcome.remove();
  const element = document.createElement("div");
  element.className = `message ${role}`;
  element.textContent = text;
  messagesElement.append(element);
  messagesElement.scrollTop = messagesElement.scrollHeight;
  return element;
}

async function checkStatus() {
  try {
    const response = await fetch("/api/status");
    const data = await response.json();
    statusElement.className = `status ${data.ollama ? "ready" : "error"}`;
    statusElement.lastElementChild.textContent = data.ollama
      ? `${data.model}${data.model_installed ? "" : " · falta descargar"}`
      : "Ollama no está iniciado";
    projectsPath.textContent = data.projects_dir;
  } catch {
    statusElement.className = "status error";
    statusElement.lastElementChild.textContent = "No se pudo comprobar Ollama";
  }
}

async function sendPrompt(text) {
  if (busy || !text.trim()) return;
  const project = projectInput.value.trim();
  if (!project) {
    addMessage("assistant", "Escribe un nombre para tu proyecto antes de continuar.");
    projectInput.focus();
    return;
  }

  busy = true;
  sendButton.disabled = true;
  promptInput.disabled = true;
  activityElement.textContent = "Pensando…";
  conversation.push({ role: "user", content: text.trim() });
  addMessage("user", text.trim());

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project, messages: conversation }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "No se pudo completar la solicitud.");
    if (data.events?.length) {
      activityElement.textContent = `Archivos actualizados: ${data.events.join(" · ")}`;
    } else {
      activityElement.textContent = "";
    }
    conversation.push({ role: "assistant", content: data.answer });
    addMessage("assistant", data.answer);
  } catch (error) {
    conversation.pop();
    addMessage("assistant", `No se pudo completar: ${error.message}`);
    activityElement.textContent = "";
    checkStatus();
  } finally {
    busy = false;
    sendButton.disabled = false;
    promptInput.disabled = false;
    promptInput.focus();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = promptInput.value;
  promptInput.value = "";
  sendPrompt(text);
});

promptInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

document.querySelectorAll(".example").forEach((button) => {
  button.addEventListener("click", () => {
    promptInput.value = button.textContent;
    promptInput.focus();
  });
});

document.querySelector("#clear").addEventListener("click", () => {
  conversation = [];
  messagesElement.innerHTML = "";
  activityElement.textContent = "";
  const welcome = document.createElement("div");
  welcome.className = "welcome";
  welcome.innerHTML = '<div class="welcome-mark">✳</div><p class="eyebrow">TU ASISTENTE DE PROGRAMACIÓN</p><h1>¿Qué vamos a crear?</h1><p class="welcome-copy">Cuéntame tu idea en español. Puedo crear los archivos de una aplicación o un juego y guardarlos en la carpeta de tu proyecto.</p><div class="examples"><button type="button" class="example">Un juego de plataformas en el navegador</button><button type="button" class="example">Una lista de tareas sencilla y bonita</button><button type="button" class="example">Explícame cómo empezar un proyecto</button></div>';
  messagesElement.append(welcome);
  welcome.querySelectorAll(".example").forEach((button) => {
    button.addEventListener("click", () => {
      promptInput.value = button.textContent;
      promptInput.focus();
    });
  });
});

checkStatus();
