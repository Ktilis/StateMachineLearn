// Observer: у каждой машины и у редактора свой снимок и свои подписчики.
type Observer<T> = (snapshot: T | null) => void;

export function createStore<T>() {
  let current: T | null = null;
  const observers: Observer<T>[] = [];

  function subscribe(observer: Observer<T>): void {
    if (!observers.includes(observer)) {
      observers.push(observer);
    }
  }

  function unsubscribe(observer: Observer<T>): void {
    const index = observers.indexOf(observer);
    if (index !== -1) {
      observers.splice(index, 1);
    }
  }

  function setSnapshot(snapshot: T | null): void {
    current = snapshot;
    for (const observer of observers) {
      observer(snapshot);
    }
  }

  return { subscribe, unsubscribe, setSnapshot, getSnapshot: () => current };
}
