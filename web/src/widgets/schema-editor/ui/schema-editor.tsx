import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { publishSchema, type Schema } from '@/entities/machine';
import { PublishSchemaButton } from '@/features/publish-schema';
import { ApiError, errorMessage } from '@/shared/api';
import './schema-editor.css';

const MAX_FILE_BYTES = 64 * 1024;
function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл.'));
    reader.readAsText(file, 'utf-8');
  });
}
export function SchemaEditor({
  schema,
  loadError,
  onPublished,
  onRefresh,
}: {
  schema: Schema | null;
  loadError: string | null;
  onPublished: (schema: Schema) => void;
  onRefresh: () => Promise<void>;
}) {
  const [draft, setDraft] = useState('');
  const [base, setBase] = useState<{ source: string; version: number } | null>(null);
  const [pending, setPending] = useState(false);
  const [reading, setReading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [filename, setFilename] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirtyRef = useRef(false);
  const publishingRef = useRef(false);
  const dirty = base !== null && draft !== base.source;
  dirtyRef.current = dirty;
  const differentServerVersion =
    schema && base && (schema.version !== base.version || schema.source !== base.source);
  const busy = pending || reading;

  useEffect(() => {
    // Пока есть черновик или идёт публикация, фоновый опрос может принести старый текст.
    if (schema && !dirtyRef.current && !publishingRef.current) {
      setDraft(schema.source);
      setBase({ source: schema.source, version: schema.version });
    }
  }, [schema, dirty]);

  const adoptServer = () => {
    if (schema) {
      setDraft(schema.source);
      setBase({ source: schema.source, version: schema.version });
      setFeedback(null);
      setFilename(null);
    }
  };
  const pickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    if (!/\.txt$/i.test(file.name)) {
      setFeedback({ kind: 'error', text: 'Выберите текстовый файл с расширением .txt.' });
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setFeedback({ kind: 'error', text: 'Файл слишком большой. Максимум — 64 КБ.' });
      return;
    }
    setReading(true);
    try {
      setDraft(await readFile(file));
      setFilename(file.name);
    } catch (cause) {
      setFeedback({ kind: 'error', text: errorMessage(cause) });
    } finally {
      setReading(false);
    }
  };
  const publish = async () => {
    if (publishingRef.current || reading || !schema) return;
    if (new TextEncoder().encode(draft).length > MAX_FILE_BYTES) {
      setFeedback({ kind: 'error', text: 'Схема слишком большая. Максимум — 64 КБ.' });
      return;
    }
    publishingRef.current = true;
    setPending(true);
    setFeedback(null);
    try {
      const next = await publishSchema(draft);
      setDraft(next.source);
      setBase({ source: next.source, version: next.version });
      onPublished(next);
      setFeedback({
        kind: 'success',
        text: `Схема v${next.version} опубликована.`,
      });
    } catch (cause) {
      const message = errorMessage(cause);
      const line = cause instanceof ApiError && cause.line ? `Строка ${cause.line}: ` : '';
      setFeedback({
        kind: 'error',
        text: line && !message.startsWith(line.trim()) ? `${line}${message}` : message,
      });
    } finally {
      publishingRef.current = false;
      setPending(false);
    }
  };

  return (
    <details className="schema-panel">
      <summary>
        <span>Редактор схемы</span>
        {schema && <span className="schema-version">v{schema.version}</span>}
        {loadError && <span className="schema-summary-error">Ошибка загрузки</span>}
      </summary>
      <textarea
        aria-label="Текст схемы"
        value={draft}
        disabled={busy || !schema}
        onChange={(e) => {
          setDraft(e.target.value);
          setFeedback(null);
        }}
        placeholder={
          schema ? 'источник:событие:цель' : loadError ? 'Схема недоступна' : 'Загрузка схемы…'
        }
        title="Формат строки — источник:событие:цель"
        rows={5}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        wrap="off"
      />
      {differentServerVersion && dirty && (
        <div className="schema-conflict" role="status">
          <span>На сервере уже v{schema.version}.</span>
          <button className="text-button" onClick={adoptServer} disabled={busy}>
            Загрузить актуальный текст
          </button>
        </div>
      )}
      <div className="schema-actions">
        <PublishSchemaButton disabled={busy || !schema} pending={pending} onPublish={publish} />
        <input
          ref={fileRef}
          type="file"
          accept=".txt,text/plain"
          onChange={(e) => {
            void pickFile(e);
          }}
          hidden
          disabled={busy || !schema}
          aria-label="Загрузить TXT-файл"
        />
        <button
          type="button"
          className="button button-secondary"
          disabled={busy || !schema}
          onClick={() => fileRef.current?.click()}
        >
          {reading ? 'Чтение…' : 'Загрузить .txt'}
        </button>
        {dirty && (
          <span className="schema-dirty">
            {filename && <span>{filename} · </span>}
            Не опубликовано
          </span>
        )}
      </div>
      <div className="schema-feedback" aria-live="polite">
        {feedback && (
          <p role={feedback.kind === 'error' ? 'alert' : 'status'}>{feedback.text}</p>
        )}
        {loadError && (
          <p role="alert">
            {loadError}{' '}
            <button
              type="button"
              className="text-button"
              onClick={() => {
                void onRefresh();
              }}
            >
              Повторить
            </button>
          </p>
        )}
      </div>
    </details>
  );
}
