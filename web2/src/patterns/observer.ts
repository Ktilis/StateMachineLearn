// Observer: при замене снимка уведомляем все подписанные функции.
import type { InstanceSnapshot } from "../types";

type Observer = (instance: InstanceSnapshot | null) => void;

export let currentInstance: InstanceSnapshot | null = null;
const observers: Observer[] = [];

export function subscribe(observer: Observer): void {
  if (!observers.includes(observer)) {
    observers.push(observer);
  }
}

export function unsubscribe(observer: Observer): void {
  const index = observers.indexOf(observer);
  if (index !== -1) {
    observers.splice(index, 1);
  }
}

export function setInstance(instance: InstanceSnapshot | null): void {
  currentInstance = instance;
  for (const observer of observers) {
    observer(instance);
  }
}
