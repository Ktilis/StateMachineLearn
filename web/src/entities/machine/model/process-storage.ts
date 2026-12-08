export const FIRST_PROCESS_KEY = 'state-machine.instance-id';

export function readStored(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // При сбое записи открытая вкладка продолжает работать с ID из памяти.
  }
}
