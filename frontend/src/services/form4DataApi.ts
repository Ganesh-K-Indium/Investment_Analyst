// Form 4 insider transactions ingested into Postgres, read-only (backend: app/api/form4_data.py).
import { apiRequest } from './http';
import type { RowsPage } from './macroApi';

export interface Form4Ticker { ticker: string; name: string | null; transactions: number; insiders: number; latest: string | null; acquired_value: number; disposed_value: number }

export const form4DataApi = {
    overview: () => apiRequest<{ tickers: Form4Ticker[] }>('/form4-data'),
    rows: (ticker: string, offset: number, limit: number) => apiRequest<RowsPage>(`/form4-data/${encodeURIComponent(ticker)}/rows?offset=${offset}&limit=${limit}`),
};
