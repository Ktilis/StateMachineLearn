// observer хранилище уведомляет всех подписчиков новым снимком
export type SnapshotObserver<T> = (snapshot: T) => void;

export class SnapshotStore<T> {
    private snapshot: T | null = null;
    private observers: SnapshotObserver<T>[] = [];

    subscribe(observer: SnapshotObserver<T>): void {
        this.observers.push(observer);
    }

    getSnapshot(): T | null {
        return this.snapshot;
    }

    setSnapshot(snapshot: T): void {
        this.snapshot = snapshot;
        for (const observer of this.observers) {
            observer(snapshot);
        }
    }
}