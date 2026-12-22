export function schemaEditor(): void {
    const form = document.querySelector<HTMLFormElement>("form#schema-form");
    const edit = document.querySelector<HTMLTextAreaElement>("textarea#schema-edit");
    const version = document.getElementById("active-schema-version");
    const status = document.getElementById("schema-status");
    const updateButton = document.querySelector<HTMLButtonElement>("button#schema-update");
    const uploadButton = document.querySelector<HTMLButtonElement>("button#schema-upload");
    const fileInput = document.querySelector<HTMLInputElement>("input#schema-file");

    // если какого-то элемента нет в хтмл, редактор не получится подключить.
    if (!form || !edit || !version || !status || !updateButton || !uploadButton || !fileInput) {
        return;
    }

    const setBusy = (busy: boolean): void => {
        updateButton.disabled = busy;
        uploadButton.disabled = busy;
        fileInput.disabled = busy;
    };

    // сделаем публикацию, когда подключим post.
    uploadButton.disabled = true;

    const loadSchema = async (): Promise<void> => {
        setBusy(true);

        try {
            const response = await fetch("/api/schema");

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const schema = await response.json();
            edit.value = schema.source;
            version.textContent = String(schema.version);
            status.textContent = "Текущая схема получена.";
        } catch {
            status.textContent = "Не удалось получить схему с сервера.";
        } finally {
            setBusy(false);
        }
    };

    // Передаём функцию как обработчик. Браузер вызовет её при клике.
    updateButton.addEventListener("click", loadSchema);

    //тоже самое, передаем ф-ию как обработчик. Браузер вызовет ее при клике, вылезет выбор файла.
    // Когда выбрали файл, читаю его текст и подставляю в поле схемы.
    fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];

        if (!file) {
            return;
        }

        setBusy(true);

        try {
            edit.value = await file.text();
            status.textContent = `Файл «${file.name}» прочитан. Можно отредактировать схему.`;
        } catch {
            status.textContent = "Не удалось прочитать файл.";
        } finally {
            fileInput.value = "";
            setBusy(false);
        }
    });

    // Отправляем значит текущий текст из редактора. Новую версию получат будущие машины.
    form.addEventListener("submit", async (event) => {
        event.preventDefault();

        if (uploadButton.disabled) {
            return;
        }

        setBusy(true);

        try {
            const response = await fetch("/api/schema", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ source: edit.value }),
            });

            const result = await response.json();

            if (!response.ok) {
                status.textContent = result.message ?? "Сервер отклонил схему.";
                return;
            }

            version.textContent = String(result.version);
            status.textContent = "Схема загружена.";
        } catch {
            status.textContent = "Не удалось отправить схему.";
        } finally {
            setBusy(false);
        }
    });

    // здесь вызываем ф-ию сразу при запуске.
    loadSchema();
}