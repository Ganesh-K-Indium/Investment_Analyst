import { create } from 'zustand';
import { reportApi, type ReportResponse } from '../services/reportApi';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

interface ReportEditorState {
    // Which report is currently loaded in the editor (null = new, not yet saved)
    editingReportId: number | null;
    editingReportLabel: string;  // company_name + date for display

    // Cached editor content so the analyst doesn't lose work on tab switch
    editorHtml: string;
    title: string;

    // Autosave status shown next to the title
    saveState: SaveState;
    lastSavedAt: string | null;

    // Draft reports list
    draftReports: ReportResponse[];
    isDraftReportsLoading: boolean;

    // Last saved report id (for PDF download)
    savedReportId: number | null;

    // A report another page (My Reports) asked the Creation tab to open
    pendingOpen: ReportResponse | null;

    // Actions
    startEditing: (report: ReportResponse) => void;
    stopEditing: () => void;
    setEditorHtml: (html: string) => void;
    setTitle: (title: string) => void;
    setSaveState: (state: SaveState, savedAt?: string) => void;
    setSavedReportId: (id: number | null) => void;
    fetchDraftReports: (userId: string, portfolioId?: string | number) => Promise<void>;
    upsertDraftInList: (report: ReportResponse) => void;
    removeDraftFromList: (reportId: number) => void;
    requestOpen: (report: ReportResponse) => void;
    clearPendingOpen: () => void;
}

const labelFor = (report: ReportResponse) => {
    const date = report.created_at
        ? new Date(report.created_at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
        : '';
    const name = report.title || `${report.company_name}${report.ticker ? ` (${report.ticker})` : ''}`;
    return `${name}${date ? ` · ${date}` : ''}`;
};

export const useReportEditorStore = create<ReportEditorState>((set) => ({
    editingReportId: null,
    editingReportLabel: '',
    editorHtml: '',
    title: '',
    saveState: 'idle',
    lastSavedAt: null,
    draftReports: [],
    isDraftReportsLoading: false,
    savedReportId: null,
    pendingOpen: null,

    startEditing: (report: ReportResponse) => {
        set({
            editingReportId: report.id,
            editingReportLabel: labelFor(report),
            title: report.title ?? '',
            saveState: 'saved',
            lastSavedAt: report.updated_at,
            savedReportId: report.id,
        });
    },

    stopEditing: () => {
        set({ editingReportId: null, editingReportLabel: '', editorHtml: '', title: '', saveState: 'idle', lastSavedAt: null });
    },

    setEditorHtml: (html) => set({ editorHtml: html }),

    setTitle: (title) => set({ title }),

    setSaveState: (saveState, savedAt) => set(savedAt ? { saveState, lastSavedAt: savedAt } : { saveState }),

    setSavedReportId: (id) => set({ savedReportId: id }),

    fetchDraftReports: async (userId: string, portfolioId?: string | number) => {
        set({ isDraftReportsLoading: true });
        try {
            const res = await reportApi.getUserReports(userId, 'draft', portfolioId, { sort: 'updated', pageSize: 100 });
            set({ draftReports: res.items });
        } catch {
            /* keep the list already shown */
        } finally {
            set({ isDraftReportsLoading: false });
        }
    },

    upsertDraftInList: (report: ReportResponse) => {
        set(state => {
            if (report.status !== 'draft') {
                return { draftReports: state.draftReports.filter(r => r.id !== report.id) };
            }
            const rest = state.draftReports.filter(r => r.id !== report.id);
            return { draftReports: [report, ...rest], editingReportLabel: state.editingReportId === report.id ? labelFor(report) : state.editingReportLabel };
        });
    },

    removeDraftFromList: (reportId: number) => {
        set(state => ({
            draftReports: state.draftReports.filter(r => r.id !== reportId),
        }));
    },

    requestOpen: (report) => set({ pendingOpen: report }),
    clearPendingOpen: () => set({ pendingOpen: null }),
}));
