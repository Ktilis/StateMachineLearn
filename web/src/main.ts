const response = await fetch("/api/instances", {
    method: "POST",
})
if (!response.ok) {
    throw new Error(response.statusText);
}

const data = await response.json();
console.log(data);

const form = document.querySelector("form");
if (form !== null) {
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const input = document.querySelector("#event-input");
        if (input instanceof HTMLInputElement) {
            const value = input.value;
           await fetch(`/api/instances/${data.id}/events`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    event: value
                }),
            })
        }
    })
}

const list = document.querySelector("#available-events");
if (list !== null) {
    for (const availableEvent of data.availableEvents) {
        const item = document.createElement("li");
        item.textContent = `${availableEvent.event} → ${availableEvent.target}`;
        list.append(item);
    }
}

const currentState = document.getElementById("id");
if (currentState !== null) {
    currentState.textContent = `Текущее состояние — ${data.currentState}`;
}