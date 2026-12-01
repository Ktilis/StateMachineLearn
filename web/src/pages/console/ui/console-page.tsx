import { useEffect, useState } from 'react';
import {
  StateTable,
  useMachineSession,
  useProcessSlots,
  usePublishedSchema,
  type ProcessSlot,
  type Schema,
} from '@/entities/machine';
import { Icon, MatrixRain } from '@/shared/ui';
import { RuntimePanel } from '@/widgets/runtime';
import { SchemaEditor } from '@/widgets/schema-editor';

function ProcessView({
  slot,
  schema,
  single,
  removeProcess,
  refreshSchema,
}: {
  slot: ProcessSlot;
  schema: Schema | null;
  single: boolean;
  removeProcess: ReturnType<typeof useProcessSlots>['removeProcess'];
  refreshSchema: () => Promise<void>;
}) {
  const session = useMachineSession(slot.storageKey);
  const headingId = `process-${slot.number}`;
  const processVersion = session.instance?.schemaVersion;
  const editorVersion = schema?.version;
  useEffect(() => {
    if (processVersion !== undefined && editorVersion !== undefined && processVersion > editorVersion) {
      void refreshSchema();
    }
  }, [processVersion, editorVersion, refreshSchema]);

  return (
    <section className="process" aria-labelledby={headingId}>
      <div className="process-heading">
        <h2 id={headingId}>Процесс {slot.number}</h2>
        {session.instance && <span className="process-version">Схема v{session.instance.schemaVersion}</span>}
      </div>
      <RuntimePanel
        session={session}
        latestSchema={schema}
        onClose={single ? undefined : () => removeProcess(slot.number, session.endProcess)}
      />
      {session.instance && (
        <details className="transition-list" open={single}>
          <summary>Таблица переходов</summary>
          <StateTable instance={session.instance} />
        </details>
      )}
    </section>
  );
}

export function ConsolePage() {
  const { slots, addProcess, removeProcess } = useProcessSlots();
  const published = usePublishedSchema();
  const [motion, setMotion] = useState(
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const changed = () => {
      if (media.matches) setMotion(false);
    };
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);

  return (
    <>
      <MatrixRain enabled={motion} />
      <main className="workspace">
        <header className="workspace-header">
          <h1>State Machine</h1>
          <button className="add-process" type="button" onClick={addProcess}>
            <span aria-hidden="true">+</span> Добавить процесс
          </button>
          <button
            type="button"
            className="motion-toggle"
            onClick={() => setMotion((value) => !value)}
            aria-label={motion ? 'Остановить фон' : 'Включить фон'}
            title={motion ? 'Остановить фон' : 'Включить фон'}
            aria-pressed={motion}
          >
            <Icon name={motion ? 'pause' : 'play'} size={14} />
            Фон
          </button>
        </header>
        {slots.map((slot) => (
          <ProcessView
            key={slot.number}
            slot={slot}
            schema={published.schema}
            single={slots.length === 1}
            removeProcess={removeProcess}
            refreshSchema={published.refresh}
          />
        ))}
        <SchemaEditor
          schema={published.schema}
          loadError={published.error}
          onPublished={published.published}
          onRefresh={published.refresh}
        />
      </main>
    </>
  );
}
