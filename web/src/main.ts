type Transition = {
    event: string;
    target: string;
}

type InstanceSnapshot = {
    id: string;
    currentState: string;
    availableEvents: Transition[];
}

const stateElement = document.getElementById("state");
const listElement = document.getElementById("list");

function renderInstance(instance: InstanceSnapshot) {
    if (stateElement !== null) {
       stateElement.textContent = instance.currentState;
    }
    if (listElement !== null) {
        listElement.replaceChildren();

        for (const transition of instance.availableEvents) {
            const listItem = document.createElement("li");
            listItem.textContent = `${transition.event} --> ${transition.target}`;
            listElement.appendChild(listItem);
        }
    }
}

// renderInstance({
//     currentState: "1",
//     availableEvents: [{ event: "login", target: "2" }],
// });

let currentInstance: InstanceSnapshot | null = null;

async function startProcess() {
    try {
        const response = await fetch("/api/instances", { method: "POST" });

        if (response.status !== 201) {
            throw new Error(`Сервер ответил таким числом ${response.status}`);
        }

        currentInstance = await response.json();
        renderInstance(currentInstance);
        console.log("ID процесса:", currentInstance.id);
    } catch (error) {
        console.error("не удался процесс чет", error);
    }
}

startProcess();

const eventForm = document.getElementById("event-form");
const eventInput = document.querySelector<HTMLInputElement>("#event-input");

if (eventForm !== null && eventInput !== null) {
    eventForm.addEventListener("submit", (submitEvent) => {
        submitEvent.preventDefault();
        console.log(eventInput.value);
    });
}