// Facade: скрываем HTTP и проверяем ответы сервера.
import type { EventResult, InstanceSnapshot, SchemaSnapshot, SendEventRequest } from "../types";

const baseUrl = "/api/instances";

export async function loadSchema(source?: string): Promise<SchemaSnapshot> {
  const data = await request("/api/schema", source === undefined ? { method: "GET" } : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source })
  });
  if (!("version" in data) || typeof data.version !== "number" ||
      !("source" in data) || typeof data.source !== "string") {
    throw new Error("Сервер вернул некорректную схему.");
  }
  return { version: data.version, source: data.source };
}

export async function createProcess(): Promise<InstanceSnapshot> {
  const data = await request(baseUrl, { method: "POST" });
  return readSnapshot(data);
}

export async function restartProcess(id: string): Promise<InstanceSnapshot> {
  const data = await request(`${baseUrl}/${id}/restart`, { method: "POST" });
  return readSnapshot(data);
}

export async function syncProcess(id: string): Promise<InstanceSnapshot> {
  const data = await request(`${baseUrl}/${id}`, { method: "GET" });
  return readSnapshot(data);
}

export async function sendEvent(currentInstance: InstanceSnapshot, eventName: string): Promise<EventResult> {
  const body: SendEventRequest = {
    event: eventName,
    currentState: currentInstance.currentState
  };
  const data = await request(`${baseUrl}/${currentInstance.id}/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  if (!("status" in data) || (data.status !== "ok" && data.status !== "Illegal") ||
      !("event" in data) || typeof data.event !== "string" ||
      !("previousState" in data) || typeof data.previousState !== "string" ||
      !("instance" in data)) {
    throw new Error("Некорректный результат события.");
  }

  // Даже при Illegal сервер сообщает актуальное состояние.
  const instance = readSnapshot(data.instance);
  return { status: data.status, event: data.event, previousState: data.previousState, instance };
}

export class ProcessClosedError extends Error {}

// Общая обработка сети, тайм-аута, чтения JSON и HTTP-ошибок.
async function request(url: string, options: RequestInit): Promise<object> {
  let response: Response;
  try {
    options.signal = AbortSignal.timeout(15000);
    response = await fetch(url, options);
  } catch {
    throw new Error("Нет ответа от сервера. Проверьте подключение.");
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Не удалось прочитать JSON. HTTP ${response.status}.`);
  }
  if (data === null || typeof data !== "object") {
    throw new Error("Некорректные данные сервера.");
  }
  if (response.ok || (response.status === 422 && "status" in data && data.status === "Illegal")) {
    return data;
  }
  if ("code" in data && (data.code === "INSTANCE_NOT_FOUND" || data.code === "INSTANCE_CLOSED")) {
    throw new ProcessClosedError("Процесс не найден или закрыт. Создайте новый процесс.");
  }
  if ("message" in data && typeof data.message === "string") {
    throw new Error(data.message);
  }
  throw new Error(`Ошибка сервера HTTP ${response.status}.`);
}

// Проверяем только данные для экрана. Полную схему разбирает сервер.
function readSnapshot(data: unknown): InstanceSnapshot {
  if (data === null || typeof data !== "object" ||
      !("id" in data) || typeof data.id !== "string" ||
      !("currentState" in data) || typeof data.currentState !== "string" ||
      !("schemaVersion" in data) || typeof data.schemaVersion !== "number" ||
      !("availableEvents" in data) || !Array.isArray(data.availableEvents)) {
    throw new Error("Сервер вернул некорректные данные процесса.");
  }
  for (const transition of data.availableEvents) {
    if (!transition || typeof transition.event !== "string" || typeof transition.target !== "string") {
      throw new Error("Некорректные данные перехода.");
    }
  }
  return {
    id: data.id,
    currentState: data.currentState,
    schemaVersion: data.schemaVersion,
    availableEvents: data.availableEvents
  };
}
