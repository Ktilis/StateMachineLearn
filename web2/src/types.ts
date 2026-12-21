// Только те поля ответа сервера, которые нужны странице.
export interface Transition {
  event: string;
  target: string;
}

export interface InstanceSnapshot {
  id: string;
  currentState: string;
  schemaVersion: number;
  availableEvents: Transition[];
}

export interface SendEventRequest {
  event: string;
  currentState: string;
}

export interface EventResult {
  status: "ok" | "Illegal";
  event: string;
  previousState: string;
  instance: InstanceSnapshot;
}

export interface SchemaSnapshot {
  version: number;
  source: string;
}
