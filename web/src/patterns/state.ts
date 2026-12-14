import type { EventFormController } from "../controllers/EventFormController";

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

export type { FormState };
export { blockedState, readyState };