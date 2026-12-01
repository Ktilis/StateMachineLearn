import { useEffect, useRef, useState } from 'react';
import { sendEvent, restartInstance, type MachineSession, type Schema } from '@/entities/machine';
import { SendEventForm } from '@/features/send-event';
import { RestartMachineButton } from '@/features/restart-machine';
import { ApiError, errorMessage } from '@/shared/api';
import './runtime-panel.css';

type Feedback = {
  kind: 'success' | 'illegal' | 'error';
  message: string;
  detail?: string;
  recover?: boolean;
};
export function RuntimePanel({
  session,
  latestSchema,
  onClose,
}: {
  session: MachineSession;
  latestSchema: Schema | null;
  onClose?: () => Promise<void>;
}) {
  const { instance, loading, ending, error, notice } = session;
  const [busy, setBusy] = useState<'event' | 'restart' | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const operation = useRef(false);
  const activeId = useRef(instance?.id);
  activeId.current = instance?.id;
  useEffect(() => {
    setFeedback(null);
  }, [instance?.id]);

  const onSend = async (event: string) => {
    if (!instance || operation.current || loading || ending) return;
    operation.current = true;
    setBusy('event');
    setFeedback(null);
    const id = instance.id;
    try {
      const result = await sendEvent(id, event);
      if (activeId.current !== id) return;
      session.acceptSnapshot(id, result.instance);
      setFeedback(
        result.status === 'Illegal'
          ? {
              kind: 'illegal',
              message: 'Illegal',
              detail: `«${result.event || '(пусто)'}» недоступно в состоянии ${result.instance.currentState}.`,
            }
          : {
              kind: 'success',
              message: `${result.event} · ${result.previousState} → ${result.instance.currentState}`,
            },
      );
    } catch (cause) {
      if (activeId.current === id)
        setFeedback({
          kind: 'error',
          message: errorMessage(cause),
          recover: cause instanceof ApiError && [404, 410].includes(cause.status),
        });
    } finally {
      operation.current = false;
      setBusy(null);
    }
  };
  const onRestart = async () => {
    if (!instance || operation.current || loading || ending) return;
    operation.current = true;
    setBusy('restart');
    setFeedback(null);
    const id = instance.id;
    try {
      const next = await restartInstance(id);
      session.replaceInstance(id, next);
    } catch (cause) {
      if (activeId.current === id)
        setFeedback({
          kind: 'error',
          message: errorMessage(cause),
          recover: cause instanceof ApiError && [404, 410].includes(cause.status),
        });
    } finally {
      operation.current = false;
      setBusy(null);
    }
  };
  const disabled = busy !== null || loading || ending;
  const newer = instance && latestSchema && latestSchema.version > instance.schemaVersion;
  const closeButton = onClose && (
    <button
      type="button"
      aria-label="Завершить процесс"
      className="runtime-link"
      disabled={disabled}
      onClick={() => {
        setFeedback(null);
        void onClose();
      }}
    >
      {ending ? 'Завершение…' : 'Завершить'}
    </button>
  );

  return (
    <div className="runtime-panel">
      {!instance ? (
        <div className="runtime-connection" role="status">
          {loading ? (
            <p>Запуск процесса…</p>
          ) : (
            <>
              <p>{error ?? 'Не удалось подключиться.'}</p>
              <div className="runtime-actions">
                <button
                  type="button"
                  className="runtime-link"
                  disabled={disabled}
                  onClick={() => {
                    void session.connect();
                  }}
                >
                  Повторить подключение
                </button>
                {closeButton}
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="runtime-summary">
            <dl>
              <div>
                <dt>Состояние</dt>
                <dd
                  data-testid="current-state"
                  aria-label={`Текущее состояние: ${instance.currentState}`}
                  title={instance.currentState}
                >
                  {instance.currentState}
                </dd>
              </div>
              <div>
                <dt>Переходов</dt>
                <dd data-testid="revision">{instance.revision}</dd>
              </div>
            </dl>
            <div className="runtime-actions">
              <RestartMachineButton
                disabled={disabled}
                pending={busy === 'restart'}
                onRestart={onRestart}
              />
              {closeButton}
            </div>
          </div>
          {newer && (
            <p className="runtime-update">
              Перезагрузка обновит схему с v{instance.schemaVersion} до v{latestSchema.version}.
            </p>
          )}
          <SendEventForm
            onSend={onSend}
            events={instance.availableEvents}
            disabled={disabled}
            pending={busy === 'event'}
          />
          <div className="runtime-feedback" aria-live="polite" aria-atomic="true">
            {error && <p role="alert">{error}</p>}
            {feedback ? (
              <p
                className={`runtime-message ${feedback.kind}`}
                role={feedback.kind === 'success' ? 'status' : 'alert'}
              >
                <strong>{feedback.message}</strong>
                {feedback.detail && <span>{feedback.detail}</span>}
                {feedback.recover && (
                  <button
                    className="runtime-link"
                    disabled={disabled}
                    onClick={() => {
                      void session.connect();
                    }}
                  >
                    Восстановить процесс
                  </button>
                )}
              </p>
            ) : notice ? (
              <p>{notice}</p>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
