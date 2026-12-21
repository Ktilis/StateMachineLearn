// Command: исполнитель передаёт команде хранилище своей машины.
import type { InstanceSnapshot } from "../types";
import type { createStore } from "./observer";
import { createProcess, restartProcess, sendEvent, syncProcess } from "./facade";

type InstanceStore = ReturnType<typeof createStore<InstanceSnapshot>>;

export interface Command {
  execute(store: InstanceStore): Promise<string>;
}

export const createCommand: Command = {
  async execute(store) {
    store.setSnapshot(await createProcess());
    return "Новый процесс создан.";
  }
};

export const restartCommand: Command = {
  async execute(store) {
    const instance = store.getSnapshot();
    if (!instance) {
      return createCommand.execute(store);
    }
    store.setSnapshot(await restartProcess(instance.id));
    return "Процесс перезапущен по активной схеме.";
  }
};

export const syncCommand: Command = {
  async execute(store) {
    const instance = store.getSnapshot();
    if (!instance) {
      throw new Error("Сначала создайте процесс.");
    }
    store.setSnapshot(await syncProcess(instance.id));
    return "Состояние синхронизировано с сервером.";
  }
};

// Объект запоминает имя события из поля ввода или кнопки.
export function sendEventCommand(eventName: string): Command {
  return {
    async execute(store) {
      const instance = store.getSnapshot();
      if (!instance) {
        throw new Error("Сначала создайте процесс.");
      }
      const result = await sendEvent(instance, eventName);
      store.setSnapshot(result.instance);
      if (result.status === "Illegal") {
        if (instance.currentState !== result.previousState) {
          throw new Error("Illegal. Состояние изменилось на сервере. Проверьте обновлённые переходы.");
        }
        throw new Error("Illegal. Событие недоступно в текущем состоянии.");
      }
      return `Событие «${result.event}» выполнено. ${result.previousState} → ${result.instance.currentState}.`;
    }
  };
}
