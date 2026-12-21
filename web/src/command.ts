export class SendEventCommand {
    id: string;
    event: string;
    currentState: string;

    constructor(id: string, event: string, currentState: string){
        this.id = id;
        this.event = event;
        this.currentState = currentState;
    }

    execute(): Promise<Response>{
        return fetch(`/api/instances/${this.id}/events`, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                event: this.event,
                currentState: this.currentState
            }),
        })
    }
}