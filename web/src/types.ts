export type Transition = {
    event: string;
    target: string;
};

export type InstanceSnapshot = {
    id: string;
    schemaVersion: number;
    currentState: string;
    availableEvents: Transition[];
};

export type SchemaSnapshot = {
    version: number;
    source: string;
};

export type EventResult = {
    status: "ok" | "Illegal";
    instance: InstanceSnapshot;
};