import { useRef, useState } from 'react';
import { FIRST_PROCESS_KEY, readStored, writeStored } from './process-storage';

const SLOTS_KEY = 'state-machine.process-slots';

export interface ProcessSlot {
  number: number;
  storageKey: string;
}

interface SlotList {
  numbers: number[];
  nextNumber: number;
}

function initialSlots(): SlotList {
  try {
    const saved = JSON.parse(readStored(SLOTS_KEY) ?? 'null');
    if (
      Array.isArray(saved?.numbers) &&
      saved.numbers.length > 0 &&
      Number.isSafeInteger(saved.nextNumber) &&
      saved.numbers.every((n: number) => Number.isSafeInteger(n) && n > 0 && n < saved.nextNumber) &&
      new Set(saved.numbers).size === saved.numbers.length
    ) {
      return saved;
    }
  } catch {
    // Первый процесс можно восстановить по старому ключу даже с повреждённым списком.
  }
  return { numbers: [1], nextNumber: 2 };
}

export function useProcessSlots() {
  const [list, setList] = useState(initialSlots);
  const current = useRef(list);
  const closing = useRef(new Set<number>());

  function save(next: SlotList) {
    current.current = next;
    writeStored(SLOTS_KEY, JSON.stringify(next));
    setList(next);
  }

  function addProcess() {
    const { numbers, nextNumber } = current.current;
    save({ numbers: [...numbers, nextNumber], nextNumber: nextNumber + 1 });
  }

  async function removeProcess(number: number, endProcess: () => Promise<boolean>) {
    const { numbers } = current.current;
    if (!numbers.includes(number) || closing.current.has(number)) return;
    // Считаем уже отправленные DELETE, иначе двумя кликами можно закрыть оба последних процесса.
    if (numbers.length - closing.current.size <= 1) return;
    closing.current.add(number);
    try {
      if (await endProcess()) {
        const latest = current.current;
        save({ ...latest, numbers: latest.numbers.filter((n) => n !== number) });
      }
    } finally {
      closing.current.delete(number);
    }
  }

  const slots: ProcessSlot[] = list.numbers.map((number) => ({
    number,
    storageKey: number === 1 ? FIRST_PROCESS_KEY : `${FIRST_PROCESS_KEY}.${number}`,
  }));
  return { slots, addProcess, removeProcess };
}
