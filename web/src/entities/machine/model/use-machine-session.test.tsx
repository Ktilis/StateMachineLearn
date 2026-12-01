import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/api';
import { useMachineSession } from './use-machine-session';
import type { MachineInstance } from './types';
import { createInstance, deleteInstance, getInstance } from '../api/machine-api';

vi.mock('../api/machine-api', () => ({
  createInstance: vi.fn(),
  deleteInstance: vi.fn(),
  getInstance: vi.fn(),
}));
const instance: MachineInstance = {
  id: 'saved-process',
  schemaVersion: 1,
  currentState: '2',
  revision: 3,
  schema: {
    version: 1,
    initialState: '1',
    source: '1:login:2\n2:logout:1',
    states: [
      { id: '1', transitions: [{ event: 'login', target: '2' }] },
      { id: '2', transitions: [{ event: 'logout', target: '1' }] },
    ],
  },
  availableEvents: [{ event: 'logout', target: '1' }],
};
beforeEach(() => {
  vi.mocked(createInstance).mockReset();
  vi.mocked(deleteInstance).mockReset();
  vi.mocked(getInstance).mockReset();
});
describe('client process lifetime', () => {
  it('resumes the same process on page refresh without creating a new one', async () => {
    sessionStorage.setItem('state-machine.instance-id', instance.id);
    vi.mocked(getInstance).mockResolvedValue(instance);
    const { result } = renderHook(() => useMachineSession());
    await waitFor(() => expect(result.current.instance?.currentState).toBe('2'));
    expect(result.current.instance?.revision).toBe(3);
    expect(createInstance).not.toHaveBeenCalled();
  });
  it('recovers an expired in-memory process after server restart', async () => {
    sessionStorage.setItem('state-machine.instance-id', 'expired');
    vi.mocked(getInstance).mockRejectedValue(new ApiError(404, 'INSTANCE_NOT_FOUND', 'Not found'));
    vi.mocked(createInstance).mockResolvedValue({
      ...instance,
      id: 'new-process',
      currentState: '1',
      revision: 0,
    });
    const { result } = renderHook(() => useMachineSession());
    await waitFor(() => expect(result.current.instance?.id).toBe('new-process'));
    expect(sessionStorage.getItem('state-machine.instance-id')).toBe('new-process');
    expect(result.current.notice).toContain('Предыдущий процесс завершён');
  });
  it('ignores a delayed response from the previous instance and older revisions', async () => {
    vi.mocked(createInstance).mockResolvedValue(instance);
    const { result } = renderHook(() => useMachineSession());
    await waitFor(() => expect(result.current.instance).not.toBeNull());
    act(() =>
      result.current.acceptSnapshot(instance.id, { ...instance, revision: 2, currentState: '1' }),
    );
    expect(result.current.instance?.revision).toBe(3);
    act(() =>
      result.current.replaceInstance(instance.id, {
        ...instance,
        id: 'replacement',
        currentState: '1',
        revision: 0,
      }),
    );
    act(() =>
      result.current.acceptSnapshot(instance.id, { ...instance, revision: 4, currentState: '2' }),
    );
    expect(result.current.instance?.id).toBe('replacement');
    expect(result.current.instance?.currentState).toBe('1');
  });
  it('restores two independent processes and only ends the requested one', async () => {
    const firstKey = 'state-machine.instance-id';
    const secondKey = 'state-machine.instance-id.2';
    sessionStorage.setItem(firstKey, 'first');
    sessionStorage.setItem(secondKey, 'second');
    vi.mocked(getInstance).mockImplementation(async (id) => ({ ...instance, id }));
    vi.mocked(deleteInstance).mockResolvedValue(undefined);

    const first = renderHook(() => useMachineSession()).result;
    const second = renderHook(() => useMachineSession(secondKey)).result;
    await waitFor(() => expect(first.current.instance?.id).toBe('first'));
    await waitFor(() => expect(second.current.instance?.id).toBe('second'));
    await act(async () => { expect(await second.current.endProcess()).toBe(true); });
    expect(deleteInstance).toHaveBeenCalledWith('second');
    expect(sessionStorage.getItem(firstKey)).toBe('first');
    expect(sessionStorage.getItem(secondKey)).toBeNull();
    expect(createInstance).not.toHaveBeenCalled();
  });
  it('keeps the session after a failed close and accepts an already deleted process on retry', async () => {
    vi.mocked(createInstance).mockResolvedValue(instance);
    vi.mocked(deleteInstance)
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'Нет связи'))
      .mockRejectedValueOnce(new ApiError(404, 'INSTANCE_NOT_FOUND', 'Уже завершён'));
    const { result } = renderHook(() => useMachineSession());
    await waitFor(() => expect(result.current.instance?.id).toBe(instance.id));
    await act(async () => { expect(await result.current.endProcess()).toBe(false); });
    expect(result.current.error).toBe('Нет связи');
    expect(result.current.ending).toBe(false);
    expect(sessionStorage.getItem('state-machine.instance-id')).toBe(instance.id);
    await act(async () => { expect(await result.current.endProcess()).toBe(true); });
    expect(sessionStorage.getItem('state-machine.instance-id')).toBeNull();
  });
});
