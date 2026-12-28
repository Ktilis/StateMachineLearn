import { SendEventCommand } from "./command";
import { schemaEditor } from "./schemaEditor";

type Machine = {
    id: string;
    currentState: string;
    schemaVersion: number;
    availableEvents: { event: string; target: string }[];
};

type FormState = {
    run(action: () => Promise<void>): Promise<void>;
};

async function requestMachine(url: string): Promise<Machine> {
    const response = await fetch(url, { method: "POST" });
    if (!response.ok) {
        throw new Error(`Ошибка HTTP ${response.status}`);
    }
    return response.json();
}

function makeCard(template: HTMLTemplateElement, machine: Machine): DocumentFragment {
    const card = template.content.cloneNode(true) as DocumentFragment;
    const id = card.querySelector("[data-id]");
    const state = card.querySelector("[data-state]");
    const version = card.querySelector("[data-version]");
    const status = card.querySelector("[data-status]");
    const list = card.querySelector("ul");
    const form = card.querySelector("form");
    const input = card.querySelector("input");
    const send = card.querySelector<HTMLButtonElement>("button[type='submit']");
    const restart = card.querySelector<HTMLButtonElement>("button[data-restart]");

    if (!id || !state || !version || !status || !list || !form || !input || !send || !restart) {
        throw new Error("Проверь HTML карточки.");
    }

    const render = () => {
        id.textContent = machine.id;
        state.textContent = machine.currentState;
        version.textContent = String(machine.schemaVersion);

        list.replaceChildren();
        for (const transition of machine.availableEvents) {
            const item = document.createElement("li");
            item.textContent = `${transition.event} → ${transition.target}`;
            list.append(item);
        }
    };

    const sendingState: FormState = {
        async run() {},
    };

    const readyState: FormState = {
        async run(action) {
            // Пока ждём ответ, повторная отправка или перезапуск пропускаются.
            formState = sendingState;
            send.disabled = true;
            restart.disabled = true;

            try {
                await action();
            } catch {
                status.textContent = "Не удалось выполнить действие.";
            } finally {
                formState = readyState;
                send.disabled = false;
                restart.disabled = false;
            }
        },
    };

    let formState = readyState;

    // Observer. Подписываюсь на отправку формы этой машины.
    form.addEventListener("submit", async (event) => {
        event.preventDefault();

        await formState.run(async () => {
            // Передаю команде ID машины, введённое событие и текущее состояние.
            const command = new SendEventCommand(machine.id, input.value, machine.currentState);
            const response = await command.do();

            if (!response.ok && response.status !== 422) {
                throw new Error(`Ошибка HTTP ${response.status}`);
            }

            const result: { instance: Machine } = await response.json();
            machine = result.instance;
            render();

            status.textContent = response.ok
                ? "Событие принято."
                : "Сервер отклонил событие.";
        });
    });

    restart.addEventListener("click", async () => {
        await formState.run(async () => {
            machine = await requestMachine(`/api/instances/${machine.id}/restart`);
            input.value = "";
            render();
            status.textContent = "Процесс перезапущен.";
        });
    });

    render();
    status.textContent = "Процесс готов.";
    return card;
}

schemaEditor();

const template = document.querySelector<HTMLTemplateElement>("template#machine-template");
const machines = document.getElementById("machines");
const addButton = document.querySelector<HTMLButtonElement>("button#add-machine");
const machinesStatus = document.getElementById("machines-status");

if (template && machines && addButton && machinesStatus) {
    const addMachine = async () => {
        addButton.disabled = true;
        try {
            const machine = await requestMachine("/api/instances");
            machines.append(makeCard(template, machine));
            machinesStatus.textContent = "";
        } catch {
            machinesStatus.textContent = "Не удалось создать машину.";
        } finally {
            addButton.disabled = false;
        }
    };

    addButton.addEventListener("click", addMachine);
    // Первую машину создаю сразу, остальные добавляются по кнопочке.
    addMachine();
}