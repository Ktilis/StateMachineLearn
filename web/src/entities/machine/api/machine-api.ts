import { request } from '@/shared/api';
import type { EventResult, MachineInstance, Schema } from '../model/types';

export const getSchema = () => request<Schema>('/schema');
export const publishSchema = (source: string) =>
  request<Schema>('/schema', { method: 'POST', body: JSON.stringify({ source }) });
export const createInstance = () => request<MachineInstance>('/instances', { method: 'POST' });
export const getInstance = (id: string) =>
  request<MachineInstance>(`/instances/${encodeURIComponent(id)}`);
export const deleteInstance = (id: string) =>
  request(`/instances/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const sendEvent = (id: string, event: string) =>
  request<EventResult>(
    `/instances/${encodeURIComponent(id)}/events`,
    { method: 'POST', body: JSON.stringify({ event }) },
    [422],
  );
export const restartInstance = (id: string) =>
  request<MachineInstance>(`/instances/${encodeURIComponent(id)}/restart`, { method: 'POST' });
