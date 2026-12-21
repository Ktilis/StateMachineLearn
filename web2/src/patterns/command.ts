// Command: исполнитель вызывает execute() у любого из трёх действий.
import { createProcess, sendEvent, syncProcess } from "./facade";

export interface Command {
  execute(): Promise<string>;
}

export const createCommand: Command = {
  async execute() {
    await createProcess();
    return "Новый процесс создан.";
  }
};

export const syncCommand: Command = {
  async execute() {
    await syncProcess();
    return "Состояние синхронизировано с сервером.";
  }
};

// Объект запоминает имя события из поля ввода или кнопки.
export function sendEventCommand(eventName: string): Command {
  return {
    async execute() {
      const result = await sendEvent(eventName);
      return `Событие «${result.event}» выполнено. ${result.previousState} → ${result.instance.currentState}.`;
    }
  };
}
