export interface Transition {
  event: string;
  target: string;
}
export interface MachineState {
  id: string;
  transitions: Transition[];
}
export interface Schema {
  version: number;
  initialState: '1';
  source: string;
  states: MachineState[];
}
export interface MachineInstance {
  id: string;
  schemaVersion: number;
  currentState: string;
  revision: number;
  schema: Schema;
  availableEvents: Transition[];
}
export interface EventResult {
  status: 'ok' | 'Illegal';
  event: string;
  previousState: string;
  instance: MachineInstance;
}
