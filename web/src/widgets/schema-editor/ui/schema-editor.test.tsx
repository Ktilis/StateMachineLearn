import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { publishSchema, type Schema } from '@/entities/machine';
import { ApiError } from '@/shared/api';
import { SchemaEditor } from './schema-editor';

vi.mock('@/entities/machine', () => ({ publishSchema: vi.fn() }));
const schema: Schema = {
  version: 1,
  initialState: '1',
  source: '1:login:2\n2:show:2\n2:logout:1',
  states: [],
};
beforeEach(() => {
  vi.mocked(publishSchema).mockReset();
});
function props() {
  return {
    schema,
    loadError: null,
    onPublished: vi.fn(),
    onRefresh: vi.fn().mockResolvedValue(undefined),
  };
}

describe('server schema editor', () => {
  it('loads the current server source and preserves unsaved text when another client publishes', async () => {
    const user = userEvent.setup();
    const p = props();
    const { rerender } = render(<SchemaEditor {...p} />);
    const toggle = screen.getByText('Редактор схемы');
    expect(toggle.closest('details')).not.toHaveAttribute('open');
    await user.click(toggle);
    const editor = screen.getByRole('textbox', { name: 'Текст схемы' });
    expect(editor).toHaveValue(schema.source);
    await user.clear(editor);
    await user.type(editor, '1:custom:1');
    await user.click(toggle);
    rerender(<SchemaEditor {...p} schema={{ ...schema, version: 2, source: '1:server:1' }} />);
    await user.click(toggle);
    expect(editor).toHaveValue('1:custom:1');
    expect(screen.getByText(/На сервере уже v2/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Загрузить актуальный текст' }));
    expect(editor).toHaveValue('1:server:1');
  });
  it('reads a TXT file into the editor and publishes exactly the selected text only on button click', async () => {
    const user = userEvent.setup();
    const p = props();
    const source = '1:open:3\n3:close:1';
    vi.mocked(publishSchema).mockResolvedValue({ ...schema, version: 2, source });
    render(<SchemaEditor {...p} />);
    await user.click(screen.getByText('Редактор схемы'));
    await user.upload(
      screen.getByLabelText('Загрузить TXT-файл'),
      new File([source], 'new-machine.txt', { type: 'text/plain' }),
    );
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Текст схемы' })).toHaveValue(source),
    );
    expect(publishSchema).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Опубликовать схему' }));
    await waitFor(() =>
      expect(p.onPublished).toHaveBeenCalledWith(expect.objectContaining({ version: 2, source })),
    );
    expect(publishSchema).toHaveBeenCalledWith(source);
    expect(screen.getByRole('status')).toHaveTextContent('Схема v2 опубликована.');
  });
  it.each(['Некорректный переход.', 'Строка 2: Некорректный переход.'])(
    'keeps invalid text and displays the validation error once: %s',
    async (message) => {
      const user = userEvent.setup();
      const p = props();
      vi.mocked(publishSchema).mockRejectedValue(new ApiError(400, 'INVALID_SCHEMA', message, 2));
      render(<SchemaEditor {...p} />);
      await user.click(screen.getByText('Редактор схемы'));
      const editor = screen.getByRole('textbox', { name: 'Текст схемы' });
      await user.clear(editor);
      await user.type(editor, 'invalid');
      await user.click(screen.getByRole('button', { name: 'Опубликовать схему' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /^Строка 2: Некорректный переход\.$/,
      );
      expect(editor).toHaveValue('invalid');
      expect(p.onPublished).not.toHaveBeenCalled();
    },
  );
});
