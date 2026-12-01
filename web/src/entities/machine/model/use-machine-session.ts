import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, errorMessage } from '@/shared/api';
import { createInstance, deleteInstance, getInstance } from '../api/machine-api';
import { FIRST_PROCESS_KEY, readStored, writeStored } from './process-storage';
import type { MachineInstance } from './types';

export function useMachineSession(storageKey = FIRST_PROCESS_KEY) {
  const [instance, setInstance] = useState<MachineInstance | null>(null);
  const [loading, setLoading] = useState(true);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const mounted = useRef(false);
  const loadingRef = useRef(false);
  const endingRef = useRef(false);
  const instanceRef = useRef<MachineInstance | null>(null);

  const connect = useCallback(async () => {
    if (loadingRef.current || endingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const id = instanceRef.current?.id ?? readStored(storageKey);
      let next: MachineInstance;
      if (id) {
        try {
          next = await getInstance(id);
        } catch (cause) {
          if (!(cause instanceof ApiError) || ![404, 410].includes(cause.status)) throw cause;
          next = await createInstance();
          if (mounted.current)
            setNotice('Предыдущий процесс завершён. Создан новый, с состояния 1.');
        }
      } else next = await createInstance();
      writeStored(storageKey, next.id);
      if (mounted.current) {
        instanceRef.current = next;
        setInstance(next);
      }
    } catch (cause) {
      if (mounted.current) setError(errorMessage(cause));
    } finally {
      loadingRef.current = false;
      if (mounted.current) setLoading(false);
    }
  }, [storageKey]);

  useEffect(() => {
    mounted.current = true;
    void connect();
    return () => {
      mounted.current = false;
    };
  }, [connect]);

  const acceptSnapshot = useCallback((expectedId: string, next: MachineInstance) => {
    const current = instanceRef.current;
    if (
      !mounted.current ||
      current?.id !== expectedId ||
      next.id !== expectedId ||
      next.revision < current.revision
    )
      return;
    instanceRef.current = next;
    setInstance(next);
  }, []);

  const replaceInstance = useCallback((expectedId: string, next: MachineInstance) => {
    if (!mounted.current || instanceRef.current?.id !== expectedId) return;
    writeStored(storageKey, next.id);
    instanceRef.current = next;
    setInstance(next);
    setNotice(null);
  }, [storageKey]);

  const endProcess = useCallback(async () => {
    if (loadingRef.current || endingRef.current) return false;
    endingRef.current = true;
    setEnding(true);
    setError(null);
    try {
      const id = instanceRef.current?.id ?? readStored(storageKey);
      if (id) await deleteInstance(id);
    } catch (cause) {
      if (!(cause instanceof ApiError) || ![404, 410].includes(cause.status)) {
        if (mounted.current) {
          setError(errorMessage(cause));
          setEnding(false);
        }
        endingRef.current = false;
        return false;
      }
    }
    writeStored(storageKey, null);
    instanceRef.current = null;
    return true;
  }, [storageKey]);

  return { instance, loading, ending, error, notice, connect, endProcess, acceptSnapshot, replaceInstance };
}

export type MachineSession = ReturnType<typeof useMachineSession>;
