import {SendEventCommand} from "./command";

const response = await fetch("/api/instances", {
    method: "POST",
})
if (!response.ok) {
    throw new Error(response.statusText);
}

let data = await response.json();

const processId = document.getElementById("process-id");
const SchemaVersion = document.getElementById("process-schema-version");

if (processId !== null) {
    processId.textContent = data.id;
}
if (SchemaVersion !== null) {
    SchemaVersion.textContent = String(data.schemaVersion);
}

console.log(data);

let stateID = data.currentState;

const eventError = document.getElementById("event-error");

const eventSubmit = document.getElementById("event-submit");

async function sendEvent() {
    const input = document.querySelector("#event-input");
    if (input instanceof HTMLInputElement) {
        let value = input.value;
        const command = new SendEventCommand(data.id, value, stateID);
        const eventResponse = await command.execute();
        if (eventResponse.ok) {
            const eventResult = await eventResponse.json();
            if (currentState !== null) {
                currentState.textContent = `Текущее состояние: ${eventResult.instance.currentState}`;
                stateID = eventResult.instance.currentState;
                renderEvents(eventResult.instance.availableEvents);
            } if (eventError !== null ) {
                eventError.textContent = ''
            }
        } else if (eventResponse.status === 422) {
            if (eventError !== null) {
                eventError.textContent = `Неверно. Сервер отклонил запрос.`
            }
        }
    }
}

type FormState = { submit(): Promise<void> }

const sendingState: FormState = {
    async submit() {

    }
}

const readyState: FormState = {
    async submit() {
        formState = sendingState;
        try {
            if (eventSubmit instanceof HTMLButtonElement){
                eventSubmit.disabled = true;
            }
            await sendEvent();
        }
        finally{
            if (eventSubmit instanceof HTMLButtonElement){
                eventSubmit.disabled = false
            }
            formState = readyState;
        }
    }
}

let formState: FormState = readyState;

const form = document.querySelector("form");

if (form !== null) {
    form.addEventListener("submit", async event => {
        event.preventDefault();
        await formState.submit();
    })
}

const list = document.querySelector("#available-events");

const renderEvents = (events: { event: string, target: string }[]) => {
    if (list !== null) {
        list.replaceChildren();
        for (const availableEvent of events) {
            const item = document.createElement("li");
            item.textContent = `${availableEvent.event} → ${availableEvent.target}`;
            list.append(item);
        }
    }
}

renderEvents(data.availableEvents);

const currentState = document.getElementById("id");
if (currentState !== null) {
    currentState.textContent = `Текущее состояние: ${data.currentState}`;
}