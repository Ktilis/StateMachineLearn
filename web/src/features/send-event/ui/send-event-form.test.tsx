import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SendEventForm } from './send-event-form';

describe('event input', () => {
  it('sends arbitrary unsupported input to the backend instead of filtering it out', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(undefined);
    render(
      <SendEventForm
        onSend={onSend}
        disabled={false}
        pending={false}
        events={[{ event: 'login', target: '2' }]}
      />,
    );
    await user.type(screen.getByRole('textbox', { name: 'Событие' }), 'unsupported');
    await user.click(screen.getByRole('button', { name: 'Отправить' }));
    expect(onSend).toHaveBeenCalledWith('unsupported');
  });
  it('keeps the input available when the state has no outgoing transitions', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(undefined);
    render(<SendEventForm onSend={onSend} disabled={false} pending={false} events={[]} />);
    expect(screen.getByText('Нет исходящих событий')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Событие' }), 'anything{Enter}');
    expect(onSend).toHaveBeenCalledWith('anything');
  });
});
