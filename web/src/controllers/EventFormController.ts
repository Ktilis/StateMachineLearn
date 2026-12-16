import type { InstanceSnapshot } from "../types";
import type { SnapshotStore } from "../patterns/observer";
import type { Command } from "../patterns/command";
import { createSendEventCommand, createRestartInstanceCommand } from "../patterns/command";
import type { FormState } from "../patterns/state";
import { blockedState, readyState } from "../patterns/state";

export class EventFormController {
    private state: FormState = blockedState;
    private store: SnapshotStore<InstanceSnapshot>;
    private statusElement: HTMLElement;

    constructor(store: SnapshotStore<InstanceSnapshot>, statusElement: HTMLElement) {
        this.store = store;
        this.statusElement = statusElement;
    }

    submit(event: string): Promise<void> {
        return this.state.submit(this, event);
    }

    restart(): Promise<void> {
        return this.state.restart(this);
    }

    async start(command: Command<InstanceSnapshot>): Promise<void> {
        this.statusElement.textContent = "Создаём процесс…";
        try {
            const instance = await command.execute();
            this.store.setSnapshot(instance);
            this.state = readyState;
            this.statusElement.textContent = "Процесс готов!!!!!";
        } catch (error) {
            this.statusElement.textContent = "а вот не удалось создать процесс. пж, проверь сервер и обнови страницу.";
            console.error(error);
        }
    }

    async send(event: string): Promise<void> {
        const instance = this.store.getSnapshot();
        if (instance === null) return;

        this.state = blockedState;
        this.statusElement.textContent = "Отправляем событие...";

        try {
            const command = createSendEventCommand(instance.id, event, instance.currentState);
            const result = await command.execute();
            this.store.setSnapshot(result.instance);
            if (result.status === "Illegal") {
                this.statusElement.textContent = result.instance.currentState !== instance.currentState
                    ? "Состояние изменилось. Проверьте доступные события и повторите запрос."
                    : "Событие недоступно в этом состоянии.";
            } else {
                this.statusElement.textContent = "Событие обработано!!!";
            }
        } catch (error) {
            this.statusElement.textContent = "Не удалось отправить событие.";
            console.error(error);
        } finally {
            this.state = readyState;
        }
    }

    async restartInstance(): Promise<void> {

        const instance = this.store.getSnapshot();

        if (instance === null) return;

        this.state = blockedState;
        this.statusElement.textContent = "Перезапускаем процесс...";

        try {
            const command = createRestartInstanceCommand(instance.id);
            this.store.setSnapshot(await command.execute());
            this.statusElement.textContent = "Процесс готов!!!!!";
        } catch (error) {
            this.statusElement.textContent = "Не удалось перезапустить процесс.";
            console.error(error);
        } finally {
            this.state = readyState;
        }
    }
}