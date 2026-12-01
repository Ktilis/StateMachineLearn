import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useProcessSlots } from './use-process-slots';

it('persists independent slots and keeps their numbers stable after closing and refreshing', async () => {
  const page = renderHook(useProcessSlots);
  const legacyKey = 'state-machine.instance-id';
  expect(page.result.current.slots).toEqual([{ number: 1, storageKey: legacyKey }]);
  act(() => {
    page.result.current.addProcess();
    page.result.current.addProcess();
  });
  await act(() => page.result.current.removeProcess(2, async () => true));
  page.unmount();

  const { result } = renderHook(useProcessSlots);
  expect(result.current.slots.map((slot) => slot.number)).toEqual([1, 3]);
  act(() => result.current.addProcess());
  expect(result.current.slots.map((slot) => slot.number)).toEqual([1, 3, 4]);
  expect(new Set(result.current.slots.map((slot) => slot.storageKey)).size).toBe(3);
});

it('does not close the last remaining process or lose a new slot added during a close', async () => {
  const { result } = renderHook(useProcessSlots);
  act(() => result.current.addProcess());
  let finish!: (success: boolean) => void;
  const firstEnd = new Promise<boolean>((resolve) => { finish = resolve; });
  const lastEnd = vi.fn(async () => true);
  let remove!: Promise<void>;
  act(() => {
    remove = result.current.removeProcess(1, () => firstEnd);
  });
  await act(() => result.current.removeProcess(2, lastEnd));
  expect(lastEnd).not.toHaveBeenCalled();
  act(() => result.current.addProcess());
  await act(async () => {
    finish(true);
    await remove;
  });
  expect(result.current.slots.map((slot) => slot.number)).toEqual([2, 3]);
  await act(() => result.current.removeProcess(2, async () => false));
  expect(result.current.slots.map((slot) => slot.number)).toEqual([2, 3]);
});
