import type { SchemaSnapshot } from "./types";
import { SnapshotStore } from "./patterns/observer";
import { SchemaFormController } from "./controllers/SchemaFormController";
import { mountInstanceCard } from "./views/instanceCard";

const schemaVersion = document.getElementById("schema-version");
const schemaForm = document.getElementById("schema-form");
const schemaFile = document.querySelector<HTMLInputElement>("#schema-file");
const schemaSource = document.querySelector<HTMLTextAreaElement>("#schema-source");
const schemaStatus = document.getElementById("schema-status");
const schemaSubmit = document.querySelector<HTMLButtonElement>("#schema-submit");
const schemaRefresh = document.querySelector<HTMLButtonElement>("#schema-refresh");
const instances = document.getElementById("instances");
const instanceTemplate = document.querySelector<HTMLTemplateElement>("#instance-template");
const addInstanceButton = document.querySelector<HTMLButtonElement>("#add-instance");

if (!schemaVersion || !schemaForm || !schemaFile || !schemaSource || !schemaStatus ||
    !schemaSubmit || !schemaRefresh || !instances || !instanceTemplate || !addInstanceButton) {
    throw new Error("Проверь ID элементов в index.html.");
}

const schemaStore = new SnapshotStore<SchemaSnapshot>();

schemaStore.subscribe((schema) => {
    schemaVersion.textContent = `Активная версия схемы: ${schema.version}.`;
    schemaSource.value = schema.source;
});

const schemaController = new SchemaFormController(schemaStore, schemaStatus, schemaSource,
    [schemaFile, schemaSource, schemaSubmit, schemaRefresh]);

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

const addInstance = () => {
    const restartButton = mountInstanceCard(instanceTemplate, instances, schemaStore);
    schemaController.registerControl(restartButton);
};

addInstanceButton.addEventListener("click", addInstance);

void schemaController.refresh();
addInstance();
