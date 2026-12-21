// Здесь связываем страницу с командами и подписываемся на изменения процесса.
import "./style.css";
import type { InstanceSnapshot } from "./types";
import { createStore } from "./patterns/observer";
import { type Command, createCommand, restartCommand, sendEventCommand, syncCommand } from "./patterns/command";
import { ProcessClosedError } from "./patterns/facade";
import { schema, schemaBusy } from "./schema";

const createButton = document.getElementById("create-instance");
const instances = document.getElementById("instances");
const template = document.getElementById("instance-template");

if (!(createButton instanceof HTMLButtonElement) || !(template instanceof HTMLTemplateElement) || !instances) {
  throw new Error("Проверьте элементы страницы в index.html.");
}

schemaBusy.subscribe((busy) => {
  createButton.disabled = Boolean(busy);
});
createButton.disabled = Boolean(schemaBusy.getSnapshot());

const addMachine = (): void => {
  const card = template.content.cloneNode(true) as DocumentFragment;
  const store = createStore<InstanceSnapshot>();
  const title = card.querySelector(".machine-title");
  const versionStatus = card.querySelector(".version-status");
  const restartButton = card.querySelector(".restart-instance");
  const syncButton = card.querySelector(".sync-instance");
  const instanceId = card.querySelector(".instance-id");
  const currentState = card.querySelector(".current-state");
  const schemaVersion = card.querySelector(".schema-version");
  const eventTable = card.querySelector(".available-events");
  const eventForm = card.querySelector(".event-form");
  const eventInput = card.querySelector(".event-input");
  const sendButton = card.querySelector(".send-event");
  const result = card.querySelector(".result");

  if (!title || !versionStatus || !(restartButton instanceof HTMLButtonElement) || !(syncButton instanceof HTMLButtonElement) ||
      !(sendButton instanceof HTMLButtonElement) || !(eventInput instanceof HTMLInputElement) ||
      !(eventTable instanceof HTMLTableSectionElement) || !(eventForm instanceof HTMLFormElement) ||
      !instanceId || !currentState || !schemaVersion || !result) {
    throw new Error("Проверьте элементы страницы в index.html.");
  }

  title.textContent = `Машина №${instances.childElementCount + 1}`;
  instances.append(card);

  const showVersion = (): void => {
    const instance = store.getSnapshot();
    const active = schema.getSnapshot();
    versionStatus.textContent = "";
    if (instance && active && instance.schemaVersion < active.version) {
      versionStatus.textContent = "Процесс работает по предыдущей версии схемы.";
    } else if (instance && active && instance.schemaVersion > active.version) {
      versionStatus.textContent = "Обновите схему с сервера.";
    }
  };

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
    const currentInstance = store.getSnapshot();
    const processUnavailable = requestInProgress || currentInstance === null;
    restartButton.disabled = requestInProgress || Boolean(schemaBusy.getSnapshot());
    restartButton.textContent = currentInstance ? "Перезапустить" : "Создать процесс";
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
      result.textContent = await command.execute(store);
    } catch (error) {
      if (error instanceof ProcessClosedError) {
        store.setSnapshot(null);
      }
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

  store.subscribe(showProcess);
  store.subscribe(showTransitions);
  store.subscribe(showVersion);
  schema.subscribe(showVersion);
  schemaBusy.subscribe(updateControls);

  restartButton.addEventListener("click", () => runCommand(restartCommand));

  syncButton.addEventListener("click", () => runCommand(syncCommand));
  eventForm.addEventListener("submit", (event) => {
    event.preventDefault();
    // Отправляем любое имя. Допустимость определяет сервер.
    runCommand(sendEventCommand(eventInput.value));
  });

  runCommand(createCommand);
};

createButton.addEventListener("click", addMachine);
addMachine();
