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

type EventResult = {
    status: "ok" | "Illegal";
    instance: InstanceSnapshot;
};

// observer хранилище уведомляет всех подписчиков новым снимком.
type InstanceObserver = (instance: InstanceSnapshot) => void;

class InstanceStore {
    private snapshot: InstanceSnapshot | null = null;
    private observers: InstanceObserver[] = [];

    subscribe(observer: InstanceObserver): void {
        this.observers.push(observer);
    }

    getSnapshot(): InstanceSnapshot | null {
        return this.snapshot;
    }

    setSnapshot(instance: InstanceSnapshot): void {
        this.snapshot = instance;
        for (const observer of this.observers) {
            observer(instance);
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
};

// command каждый объект хранит действие и запускает его через execute().
type Command<Result> = { execute(): Promise<Result> };

const createInstanceCommand: Command<InstanceSnapshot> = {
    execute: () => api.createInstance(),
};

function createSendEventCommand(id: string, event: string): Command<EventResult> {
    return { execute: () => api.sendEvent(id, event) };
}

// state поведение submit зависит от текущего объекта режима.
type FormState = {
    submit(controller: EventFormController, event: string): Promise<void>;
};

const blockedState: FormState = {
    async submit() {
        // Пока нет процесса или идёт запрос, повторная отправка ничего не делает.
    },
};

const readyState: FormState = {
    submit(controller, event) {
        return controller.send(event);
    },
};

class EventFormController {
    private state: FormState = blockedState;
    private store: InstanceStore;
    private statusElement: HTMLElement;

    constructor(store: InstanceStore, statusElement: HTMLElement) {
        this.store = store;
        this.statusElement = statusElement;
    }

    submit(event: string): Promise<void> {
        return this.state.submit(this, event);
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
}

const stateElement = document.getElementById("state");
const listElement = document.getElementById("list");
const eventForm = document.getElementById("event-form");
const eventInput = document.querySelector<HTMLInputElement>("#event-input");
const eventStatus = document.getElementById("event-status");

if (!stateElement || !listElement || !eventForm || !eventInput || !eventStatus) {
    throw new Error("Проверь ID элементов в index.html.");
}

const instanceStore = new InstanceStore();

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

const controller = new EventFormController(instanceStore, eventStatus);

eventForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void controller.submit(eventInput.value);
});

void controller.start(createInstanceCommand);