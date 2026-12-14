import type { SchemaSnapshot } from "../types";
import type { SnapshotStore } from "../patterns/observer";
import type { Command } from "../patterns/command";
import { getSchemaCommand, createPublishSchemaCommand } from "../patterns/command";

export class SchemaFormController {
    private busy = false;

    constructor(
        private store: SnapshotStore<SchemaSnapshot>,
        private statusElement: HTMLElement,
        private sourceElement: HTMLTextAreaElement,
        private controls: (HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement)[],
    ) {}

    registerControl(control: HTMLButtonElement): void {
        this.controls.push(control);
        control.disabled = this.busy;
    }

    private setBusy(busy: boolean): void {
        this.busy = busy;
        for (const control of this.controls) {
            control.disabled = busy;
        }
    }

    private async execute(command: Command<SchemaSnapshot>, status: string, success: string): Promise<void> {
        if (this.busy) return;

        this.setBusy(true);
        this.statusElement.textContent = status;
        try {
            const schema = await command.execute();
            this.store.setSnapshot(schema);
            this.statusElement.textContent = success;
        } catch (error) {
            this.statusElement.textContent = error instanceof Error ? error.message : "Не удалось получить схему.";
            console.error(error);
        } finally {
            this.setBusy(false);
        }
    }

    refresh(): Promise<void> {
        return this.execute(getSchemaCommand, "Получаем схему...", "Схема обновлена.");
    }

    publish(): Promise<void> {
        return this.execute(createPublishSchemaCommand(this.sourceElement.value), "Загружаем схему...", "Схема загружена!!!");
    }

    async readFile(file: File): Promise<void> {
        if (this.busy) return;

        this.setBusy(true);
        this.statusElement.textContent = "Читаем файл...";
        try {
            if (file.size > 65536) {
                throw new Error("Размер схемы превышает 65536 байт");
            }
            const source = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
            this.sourceElement.value = source;
            this.statusElement.textContent = `Файл ${file.name} прочитан. Можно загрузить схему.`;
        } catch (error) {
            this.statusElement.textContent = error instanceof Error ? error.message : "Не удалось прочитать файл.";
            console.error(error);
        } finally {
            this.setBusy(false);
        }
    }
}