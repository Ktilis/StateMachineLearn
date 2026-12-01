import { useId, useState, type FormEvent } from 'react';
import type { Transition } from '@/entities/machine';

export function SendEventForm({
  onSend,
  disabled,
  pending,
  events,
}: {
  onSend: (event: string) => Promise<void>;
  disabled: boolean;
  pending: boolean;
  events: Transition[];
}) {
  const [event, setEvent] = useState('');
  const inputId = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!disabled) void onSend(event);
  };
  return (
    <form onSubmit={submit} className="event-form">
      <label htmlFor={inputId} className="sr-only">
        Событие
      </label>
      <div className="event-field">
        <input
          id={inputId}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Событие"
          value={event}
          onChange={(e) => setEvent(e.target.value)}
          disabled={disabled}
        />
        <button className="button button-primary" type="submit" disabled={disabled}>
          {pending ? 'Отправка…' : 'Отправить'}
        </button>
      </div>
      <div className="event-shortcuts">
        {events.length ? (
          <>
            <span>Доступны</span>
            {events.map((item) => (
              <button
                key={item.event}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setEvent(item.event);
                  void onSend(item.event);
                }}
                title={`Отправить «${item.event}» и перейти в состояние ${item.target}`}
              >
                {item.event}
              </button>
            ))}
          </>
        ) : (
          <span>Нет исходящих событий</span>
        )}
      </div>
    </form>
  );
}
