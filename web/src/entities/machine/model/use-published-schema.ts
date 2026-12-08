import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/shared/api';
import { getSchema } from '../api/machine-api';
import type { Schema } from './types';

export function usePublishedSchema() {
  const [schema, setSchema] = useState<Schema | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(true);
  const pending = useRef(false);
  // После публикации пропускаем ответы на запросы, начатые до неё.
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    const started = generation.current;
    try {
      const next = await getSchema();
      if (active.current && started === generation.current) {
        setSchema(next);
        setError(null);
      }
    } catch (cause) {
      if (active.current && started === generation.current) setError(errorMessage(cause));
    } finally {
      pending.current = false;
    }
  }, []);
  const published = useCallback((next: Schema) => {
    generation.current++;
    setSchema(next);
    setError(null);
  }, []);
  useEffect(() => {
    active.current = true;
    void refresh();
    const interval = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 7000);
    const focus = () => {
      void refresh();
    };
    window.addEventListener('focus', focus);
    return () => {
      active.current = false;
      clearInterval(interval);
      window.removeEventListener('focus', focus);
    };
  }, [refresh]);
  return { schema, error, refresh, published };
}
