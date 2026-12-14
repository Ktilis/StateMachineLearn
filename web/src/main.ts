type Transition = {
    event: string;
    target: string;
};

type InstanceSnapshot = {
    id: string;
    schemaVersion: number;
    currentState: string;
    availableEvents: Transition[];
};

type SchemaSnapshot = {
    version: number;
    source: string;
};

type EventResult = {
    status: "ok" | "Illegal";
    instance: InstanceSnapshot;
};

// observer хранилище уведомляет всех подписчиков новым снимком
type SnapshotObserver<T> = (snapshot: T) => void;

class SnapshotStore<T> {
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

const api = {
    async createInstance(): Promise<InstanceSnapshot> {
        const response = await fetch("/api/instances", { method: "POST" });
        if (response.status !== 201) {
            throw new Error(`Создание процесса: HTTP ${response.status}`);
        }
        return response.json();
    },

    async sendEvent(id: string, event: string): Promise<EventResult> {
        const response = await fetch(`/api/instances/${id}/events`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ event }),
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

// command каждый объект хранит действие и запускает его через execute()
type Command<Result> = { execute(): Promise<Result> };

const createInstanceCommand: Command<InstanceSnapshot> = {
    execute: () => api.createInstance(),
};

function createSendEventCommand(id: string, event: string): Command<EventResult> {
    return { execute: () => api.sendEvent(id, event) };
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

// state поведение submit зависит от текущего объекта режима
type FormState = {
    submit(controller: EventFormController, event: string): Promise<void>;
    restart(controller: EventFormController): Promise<void>;
};

const blockedState: FormState = {
    async submit() {
        // пока нет процесса или идёт запрос, повторная отправка ничего не делает
    },
    async restart() {
        // во время запроса тоже не перезапускаем процесс
    },
};

const readyState: FormState = {
    submit(controller, event) {
        return controller.send(event);
    },
    restart(controller) {
        return controller.restartInstance();
    },
};

class EventFormController {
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
            const command = createSendEventCommand(instance.id, event);
            const result = await command.execute();
            this.store.setSnapshot(result.instance);
            this.statusElement.textContent = result.status === "Illegal"
                ? "Событие недоступно в этом состоянии."
                : "Событие обработано!!!";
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

class SchemaFormController {
    private busy = false;

    constructor(
        private store: SnapshotStore<SchemaSnapshot>,
        private statusElement: HTMLElement,
        private sourceElement: HTMLTextAreaElement,
        private controls: (HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement)[],
    ) {}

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

const stateElement = document.getElementById("state");
const listElement = document.getElementById("list");
const eventForm = document.getElementById("event-form");
const eventInput = document.querySelector<HTMLInputElement>("#event-input");
const eventStatus = document.getElementById("event-status");
const schemaVersion = document.getElementById("schema-version");
const schemaVersionStatus = document.getElementById("schema-version-status");
const schemaForm = document.getElementById("schema-form");
const schemaFile = document.querySelector<HTMLInputElement>("#schema-file");
const schemaSource = document.querySelector<HTMLTextAreaElement>("#schema-source");
const schemaStatus = document.getElementById("schema-status");
const schemaSubmit = document.querySelector<HTMLButtonElement>("#schema-submit");
const schemaRefresh = document.querySelector<HTMLButtonElement>("#schema-refresh");
const restartButton = document.querySelector<HTMLButtonElement>("#restart");

if (!stateElement || !listElement || !eventForm || !eventInput || !eventStatus || !schemaVersion ||
    !schemaVersionStatus || !schemaForm || !schemaFile || !schemaSource || !schemaStatus ||
    !schemaSubmit || !schemaRefresh || !restartButton) {
    throw new Error("Проверь ID элементов в index.html.");
}

const instanceStore = new SnapshotStore<InstanceSnapshot>();
const schemaStore = new SnapshotStore<SchemaSnapshot>();

instanceStore.subscribe((instance) => {
    stateElement.textContent = `Состояние: ${instance.currentState}. Версия схемы: ${instance.schemaVersion}.`;
});

instanceStore.subscribe((instance) => {
    listElement.replaceChildren();

    for (const transition of instance.availableEvents) {
        const item = document.createElement("li");
        item.textContent = `${transition.event} → ${transition.target}`;
        listElement.appendChild(item);
    }
});

schemaStore.subscribe((schema) => {
    schemaVersion.textContent = `Активная версия схемы: ${schema.version}.`;
    schemaSource.value = schema.source;
});

const updateVersionStatus = () => {
    const instance = instanceStore.getSnapshot();
    const schema = schemaStore.getSnapshot();
    if (!instance || !schema) return;

    schemaVersionStatus.textContent = instance.schemaVersion < schema.version
        ? "Процесс работает по предыдущей версии схемы."
        : instance.schemaVersion > schema.version ? "Обнови активную схему." : "";
};

instanceStore.subscribe(updateVersionStatus);
schemaStore.subscribe(updateVersionStatus);

const controller = new EventFormController(instanceStore, eventStatus);
const schemaController = new SchemaFormController(schemaStore, schemaStatus, schemaSource,
    [schemaFile, schemaSource, schemaSubmit, schemaRefresh, restartButton]);

eventForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void controller.submit(eventInput.value);
});

schemaForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void schemaController.publish();
});

schemaFile.addEventListener("change", () => {
    const file = schemaFile.files?.[0];
    if (file) {
        void schemaController.readFile(file);
        schemaFile.value = "";
    }
});

schemaRefresh.addEventListener("click", () => {
    void schemaController.refresh();
});

restartButton.addEventListener("click", () => {
    void controller.restart();
});

void schemaController.refresh();
void controller.start(createInstanceCommand);
