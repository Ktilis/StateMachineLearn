import type { SchemaSnapshot } from "./types";
import { createStore } from "./patterns/observer";
import { loadSchema } from "./patterns/facade";

export const schema = createStore<SchemaSnapshot>();
export const schemaBusy = createStore<boolean>();

const form = document.getElementById("schema-form");
const source = document.getElementById("schema-source");
const fileInput = document.getElementById("schema-file");
const refresh = document.getElementById("schema-refresh");
const version = document.getElementById("active-version");
const status = document.getElementById("schema-status");

if (!(form instanceof HTMLFormElement) || !(source instanceof HTMLTextAreaElement) ||
    !(fileInput instanceof HTMLInputElement) || !refresh || !version || !status) {
  throw new Error("Проверьте редактор схемы в index.html.");
}

schema.subscribe((snapshot) => {
  if (snapshot) {
    version.textContent = `Версия ${snapshot.version}`;
    source.value = snapshot.source;
  }
});

schemaBusy.subscribe((busy) => {
  for (const control of form.querySelectorAll("button, input, textarea")) {
    if (control instanceof HTMLButtonElement || control instanceof HTMLInputElement ||
        control instanceof HTMLTextAreaElement) {
      control.disabled = Boolean(busy);
    }
  }
});

const runAction = async (action: () => Promise<string>): Promise<void> => {
  if (schemaBusy.getSnapshot()) {
    return;
  }
  schemaBusy.setSnapshot(true);
  status.classList.remove("error");
  status.textContent = "Обработка схемы…";
  try {
    status.textContent = await action();
  } catch (error) {
    status.classList.add("error");
    status.textContent = error instanceof Error ? error.message : "Не удалось обработать схему.";
    if (!schema.getSnapshot()) {
      version.textContent = "Ошибка загрузки";
    }
  } finally {
    schemaBusy.setSnapshot(false);
  }
};

const refreshSchema = async (): Promise<string> => {
  schema.setSnapshot(await loadSchema());
  return "Загружена активная схема.";
};

form.addEventListener("submit", (event) => {
  event.preventDefault();
  runAction(async () => {
    schema.setSnapshot(await loadSchema(source.value));
    return "Схема опубликована. Она применяется к новым и перезапущенным процессам.";
  });
});

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (!file) {
    return;
  }
  runAction(async () => {
    if (file.size > 65536) {
      throw new Error("Размер схемы превышает 65536 байт.");
    }
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const data = await file.arrayBuffer();
    try {
      source.value = decoder.decode(data);
    } catch {
      throw new Error("Сохраните файл в кодировке UTF-8.");
    }
    return `Файл «${file.name}» прочитан. Можно опубликовать схему.`;
  });
});

refresh.addEventListener("click", () => runAction(refreshSchema));
runAction(refreshSchema);
