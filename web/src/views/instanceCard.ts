import type { InstanceSnapshot, SchemaSnapshot } from "../types";
import { SnapshotStore } from "../patterns/observer";
import { createInstanceCommand } from "../patterns/command";
import { EventFormController } from "../controllers/EventFormController";

export function mountInstanceCard(template: HTMLTemplateElement, container: HTMLElement,
    schemaStore: SnapshotStore<SchemaSnapshot>): HTMLButtonElement {
    const card = template.content.cloneNode(true) as DocumentFragment;
    const title = card.querySelector('[data-role="instance-title"]');
    const state = card.querySelector('[data-role="state"]');
    const versionStatus = card.querySelector('[data-role="schema-version-status"]');
    const list = card.querySelector('[data-role="list"]');
    const form = card.querySelector('[data-role="event-form"]');
    const input = card.querySelector<HTMLInputElement>('[data-role="event-input"]');
    const status = card.querySelector<HTMLElement>('[data-role="event-status"]');
    const restart = card.querySelector<HTMLButtonElement>('[data-role="restart"]');

    if (!title || !state || !versionStatus || !list || !form || !input || !status || !restart) {
        throw new Error("Проверь шаблон карточки в index.html.");
    }

    title.textContent = `Машина №${container.childElementCount + 1}`;
    container.appendChild(card);

    const store = new SnapshotStore<InstanceSnapshot>();
    const controller = new EventFormController(store, status);

    store.subscribe((instance) => {
        state.textContent = `Состояние: ${instance.currentState}. Версия схемы: ${instance.schemaVersion}.`;
        list.replaceChildren();
        for (const { event, target } of instance.availableEvents) {
            const item = document.createElement("li");
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = `${event} → ${target}`;
            button.addEventListener("click", () => void controller.submit(event));
            item.appendChild(button);
            list.appendChild(item);
        }
    });

    const updateVersionStatus = () => {
        const instance = store.getSnapshot();
        const schema = schemaStore.getSnapshot();
        if (!instance || !schema) return;

        versionStatus.textContent = instance.schemaVersion < schema.version
            ? "Процесс работает по предыдущей версии схемы."
            : instance.schemaVersion > schema.version ? "Обнови активную схему." : "";
    };
    store.subscribe(updateVersionStatus);
    schemaStore.subscribe(updateVersionStatus);

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        void controller.submit(input.value);
    });
    restart.addEventListener("click", () => void controller.restart());
    void controller.start(createInstanceCommand);
    return restart;
}
