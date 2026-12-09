// Locally stored macro series (FRED, BLS), read-only (backend: app/api/macro_data.py).
import { apiRequest } from './http';

export interface MacroSeries {
    key: string; name: string; series_id: string | null; source: string | null; frequency: string | null; unit: string | null;
    rows: number; file: string; first_date: string | null; last_date: string | null; latest_value: string | null;
}
export interface MacroOverview { last_sync: string | null; source: string | null; series: MacroSeries[] }
export interface RowsPage { columns: string[]; numeric?: string[]; rows: string[][]; total: number }       // numeric: columns to right-align

export const macroApi = {
    overview: () => apiRequest<MacroOverview>('/macro-data'),
    rows: (key: string, offset: number, limit: number) => apiRequest<RowsPage>(`/macro-data/${encodeURIComponent(key)}/rows?offset=${offset}&limit=${limit}`),
};
