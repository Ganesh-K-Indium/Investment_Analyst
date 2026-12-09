// NYSE sample-file showcase (backend: app/api/nyse_samples.py). Removable together with features/dataSources/NyseSamplesSection.tsx.
import { apiRequest } from './http';
import type { RowsPage } from './macroApi';

export interface NyseSaved { file: string; exchange: string; date: string; rows: number; size_kb: number; downloaded_at: string }
export interface NyseOverview { saved: NyseSaved[]; available: { exchange: string; date: string }[]; demo_set: { exchange: string; date: string }[]; note: string }

export const nyseSamplesApi = {
    overview: () => apiRequest<NyseOverview>('/nyse-samples'),
    download: (exchange: string, date: string) => apiRequest<NyseSaved>('/nyse-samples/download', { method: 'POST', body: JSON.stringify({ exchange, date }) }),
    demo: () => apiRequest<{ saved: NyseSaved[]; failed: { exchange: string; date: string; error: string }[] }>('/nyse-samples/demo', { method: 'POST' }),
    rows: (file: string, offset: number, limit: number) => apiRequest<RowsPage>(`/nyse-samples/${encodeURIComponent(file)}/rows?offset=${offset}&limit=${limit}`),
    remove: (file: string) => apiRequest<void>(`/nyse-samples/${encodeURIComponent(file)}`, { method: 'DELETE' }),
};
