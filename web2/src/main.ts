// Здесь связываем страницу с командами и подписываемся на изменения процесса.
import "./style.css";
import type { InstanceSnapshot } from "./types";
import { currentInstance, subscribe } from "./patterns/observer";
import { type Command, createCommand, sendEventCommand, syncCommand } from "./patterns/command";

const createButton = document.getElementById("create-instance");
const syncButton = document.getElementById("sync-instance");
const instanceId = document.getElementById("instance-id");
const currentState = document.getElementById("current-state");
const schemaVersion = document.getElementById("schema-version");
const eventTable = document.getElementById("available-events");
const eventForm = document.getElementById("event-form");
const eventInput = document.getElementById("event-input");
const sendButton = document.getElementById("send-event");
const result = document.getElementById("result");

if (!(createButton instanceof HTMLButtonElement) || !(syncButton instanceof HTMLButtonElement) ||
    !(sendButton instanceof HTMLButtonElement) || !(eventInput instanceof HTMLInputElement) ||
    !(eventTable instanceof HTMLTableSectionElement) || !(eventForm instanceof HTMLFormElement) ||
    !instanceId || !currentState || !schemaVersion || !result) {
  throw new Error("Проверьте элементы страницы в index.html.");
}

// Первый наблюдатель обновляет сведения о процессе.
const showProcess = (instance: InstanceSnapshot | null): void => {
  instanceId.textContent = instance?.id ?? "—";
  currentState.textContent = instance?.currentState ?? "—";
  schemaVersion.textContent = String(instance?.schemaVersion ?? "—");
};

// Второй наблюдатель строит таблицу из готовых переходов сервера.
const showTransitions = (instance: InstanceSnapshot | null): void => {
  eventTable.replaceChildren();
  if (instance === null) {
    return;
  }
  if (instance.availableEvents.length === 0) {
    const cell = eventTable.insertRow().insertCell();
    cell.colSpan = 2;
    cell.textContent = "Нет доступных переходов.";
  }
  for (const transition of instance.availableEvents) {
    const row = eventTable.insertRow();
    const button = document.createElement("button");
    button.textContent = transition.event;
    button.addEventListener("click", () => {
      runCommand(sendEventCommand(transition.event));
    });
    row.insertCell().append(button);
    row.insertCell().textContent = transition.target;
  }
};

let requestInProgress = false;

const updateControls = (): void => {
  const processUnavailable = requestInProgress || currentInstance === null;
  createButton.disabled = requestInProgress;
  syncButton.disabled = processUnavailable;
  eventInput.disabled = processUnavailable;
  sendButton.disabled = processUnavailable;
  for (const button of eventTable.querySelectorAll("button")) {
    button.disabled = processUnavailable;
  }
};

// Общий исполнитель команд. Пока ждём ответ, повторный запуск игнорируется.
const runCommand = async (command: Command): Promise<void> => {
  if (requestInProgress) {
    return;
  }
  requestInProgress = true;
  try {
    updateControls();
    result.classList.remove("error");
    result.textContent = "Ожидаем ответ сервера…";
    result.textContent = await command.execute();
  } catch (error) {
    result.classList.add("error");
    if (error instanceof Error) {
      result.textContent = error.message;
    } else {
      result.textContent = "Не удалось выполнить действие.";
    }
  } finally {
    requestInProgress = false;
    updateControls();
  }
};

subscribe(showProcess);
subscribe(showTransitions);

createButton.addEventListener("click", () => runCommand(createCommand));
syncButton.addEventListener("click", () => runCommand(syncCommand));
eventForm.addEventListener("submit", (event) => {
  event.preventDefault();
  // Отправляем любое имя. Допустимость определяет сервер.
  runCommand(sendEventCommand(eventInput.value));
});

runCommand(createCommand);
