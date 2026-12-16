import { api } from "../api";
import type { InstanceSnapshot, EventResult, SchemaSnapshot } from "../types";

// command каждый объект хранит действие и запускает его через execute()
type Command<Result> = { execute(): Promise<Result> };

export const createInstanceCommand: Command<InstanceSnapshot> = {
    execute: () => api.createInstance(),
};

function createSendEventCommand(id: string, event: string, currentState: string): Command<EventResult> {
    return { execute: () => api.sendEvent(id, event, currentState) };
}

const getSchemaCommand: Command<SchemaSnapshot> = {
    execute: () => api.getSchema(),
};

function createPublishSchemaCommand(source: string): Command<SchemaSnapshot> {
    return { execute: () => api.publishSchema(source) };
}

function createRestartInstanceCommand(id: string): Command<InstanceSnapshot> {
    return { execute: () => api.restartInstance(id) };
}

export type { Command };
export {
    createSendEventCommand,
    getSchemaCommand,
    createPublishSchemaCommand,
    createRestartInstanceCommand,
};