import type { InstanceSnapshot, EventResult, SchemaSnapshot } from "./types";

export const api = {
    async createInstance(): Promise<InstanceSnapshot> {
        const response = await fetch("/api/instances", { method: "POST" });
        if (response.status !== 201) {
            throw new Error(`Создание процесса: HTTP ${response.status}`);
        }
        return response.json();
    },

    async sendEvent(id: string, event: string, currentState: string): Promise<EventResult> {
        const response = await fetch(`/api/instances/${id}/events`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ event, currentState }),
        });
        if (response.status !== 200 && response.status !== 422) {
            throw new Error(`Отправка события: HTTP ${response.status}`);
        }
        return response.json();
    },

    async getSchema(): Promise<SchemaSnapshot> {
        const response = await fetch("/api/schema");
        if (response.status !== 200) {
            throw new Error(`Получение схемы: HTTP ${response.status}`);
        }
        return response.json();
    },

    async publishSchema(source: string): Promise<SchemaSnapshot> {
        const response = await fetch("/api/schema", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ source }),
        });
        if (response.status !== 200) {
            const error = await response.json().catch(() => null);
            throw new Error(error?.message ?? `Загрузка схемы: HTTP ${response.status}`);
        }
        return response.json();
    },

    async restartInstance(id: string): Promise<InstanceSnapshot> {
        const response = await fetch(`/api/instances/${id}/restart`, { method: "POST" });
        if (response.status !== 201) {
            throw new Error(`Перезапуск процесса: HTTP ${response.status}`);
        }
        return response.json();
    },
};