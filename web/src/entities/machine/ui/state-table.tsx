import type { MachineInstance } from '../model/types';

export function StateTable({ instance }: { instance: MachineInstance }) {
  return (
    <div className="state-table-scroll">
      <table className="state-table">
        <caption className="sr-only">Состояния и переходы текущей машины</caption>
        <thead>
          <tr>
            <th scope="col">Состояние</th>
            <th scope="col">Событие</th>
            <th scope="col">Цель</th>
          </tr>
        </thead>
        <tbody>
          {instance.schema.states.flatMap((state) => {
            const transitions = state.transitions.length
              ? state.transitions
              : [{ event: '', target: '' }];
            return transitions.map((transition) => (
              <tr
                key={`${state.id}:${transition.event}`}
                className={state.id === instance.currentState ? 'current-state-row' : ''}
                aria-current={state.id === instance.currentState ? 'true' : undefined}
              >
                <td>
                  <span className="state-id">{state.id}</span>
                </td>
                <td>
                  {transition.event ? (
                    <code>{transition.event}</code>
                  ) : (
                    <span className="muted">Нет событий</span>
                  )}
                </td>
                <td>{transition.target || '—'}</td>
              </tr>
            ));
          })}
        </tbody>
      </table>
    </div>
  );
}
