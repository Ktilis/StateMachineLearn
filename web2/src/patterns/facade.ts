// Facade: три операции скрывают HTTP и обновляют общий снимок.
import type { EventResult, InstanceSnapshot, SendEventRequest } from "../types";
import { currentInstance, setInstance } from "./observer";

const baseUrl = "/api/instances";

export async function createProcess(): Promise<void> {
  const data = await request(baseUrl, { method: "POST" });
  setInstance(readSnapshot(data));
}

export async function syncProcess(): Promise<void> {
  if (currentInstance === null) {
    throw new Error("Сначала создайте процесс.");
  }
  const data = await request(`${baseUrl}/${currentInstance.id}`, { method: "GET" });
  setInstance(readSnapshot(data));
}

export async function sendEvent(eventName: string): Promise<EventResult> {
  if (currentInstance === null) {
    throw new Error("Сначала создайте процесс.");
  }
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
  setInstance(instance);
  if (data.status === "Illegal") {
    if (body.currentState !== data.previousState) {
      throw new Error("Illegal. Состояние изменилось на сервере. Проверьте обновлённые переходы.");
    }
    throw new Error("Illegal. Событие недоступно в текущем состоянии.");
  }
  return { status: data.status, event: data.event, previousState: data.previousState, instance };
}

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
    setInstance(null);
    throw new Error("Процесс не найден или закрыт. Создайте новый процесс.");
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
