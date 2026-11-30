import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import { useAuth } from '../../../context/useAuth';
import { useClipboardStore } from '../../../store/clipboardStore';
import { useReportEditorStore } from '../../../store/reportEditorStore';
import { reportApi, type ReportResponse, type DraftItem, type AssistAction } from '../../../services/reportApi';
import { ResizableSidebar, Modal } from '../../ui';
import { useResizableSidebar } from '../../../hooks/useResizableSidebar';
import { EmailReportDialog } from '../../reports/EmailReportDialog';
import { buildExtensions } from './editor/extensions';
import { EditorToolbar } from './editor/EditorToolbar';
import { SelectionMenu } from './editor/SelectionMenu';
import { AI_ACTIONS } from './editor/aiActions';
import { InsertMenu } from './editor/InsertMenu';
import { Outline } from './editor/Outline';
import { AiResultCard, type AiSuggestion } from './editor/AiResultCard';
import { Icon } from './editor/icons';
import { clipToHtml, compactHtml, countWords, markdownToHtml, sanitizeHtml, selectionHtml, selectionText, surroundingText } from './editor/html';
import { ClipPanel } from './ClipPanel';
import { SummariesPanel } from './SummariesPanel';
import { DraftsPanel } from './DraftsPanel';
import { VersionHistory } from './VersionHistory';
import './Creation.css';

interface Company {
    id: string;
    name: string;
    ticker: string;
    sector?: string;
}

interface CreationProps {
    projectId: string;
    projectName: string;
    companies?: Company[];
}

type Panel = 'clips' | 'summaries' | 'drafts';

const AUTOSAVE_MS = 1500;

interface AiRequest {
    action: AssistAction;
    instruction?: string;
    label: string;
    html: string;
    context: string;
    from: number;
    to: number;
    mode: AiSuggestion['mode'];
    seq: number;
}

/** Position just after the top-level block containing `pos` — where "insert below" content goes. */
function afterBlock(editor: Editor, pos: number): number {
    const $pos = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size));
    return $pos.depth >= 1 ? $pos.after(1) : pos;
}

const Creation: React.FC<CreationProps> = ({ projectId, projectName, companies = [] }) => {
    const { userId } = useAuth();
    const portfolioId = projectId ? parseInt(projectId, 10) : undefined;

    // ── Stores ───────────────────────────────────────────────────────────────
    const clipItems = useClipboardStore(s => s.items);
    const clipIsLoading = useClipboardStore(s => s.isLoading);
    const clipInit = useClipboardStore(s => s.init);
    const clipAdd = useClipboardStore(s => s.addItem);
    const clipRemove = useClipboardStore(s => s.removeItem);
    const clipUpdate = useClipboardStore(s => s.updateItem);
    const clipReorder = useClipboardStore(s => s.reorder);
    const clipClearAll = useClipboardStore(s => s.clearAll);

    const editingReportId = useReportEditorStore(s => s.editingReportId);
    const storedEditorHtml = useReportEditorStore(s => s.editorHtml);
    const setStoredEditorHtml = useReportEditorStore(s => s.setEditorHtml);
    const title = useReportEditorStore(s => s.title);
    const setTitle = useReportEditorStore(s => s.setTitle);
    const saveState = useReportEditorStore(s => s.saveState);
    const lastSavedAt = useReportEditorStore(s => s.lastSavedAt);
    const setSaveState = useReportEditorStore(s => s.setSaveState);
    const draftReports = useReportEditorStore(s => s.draftReports);
    const isDraftReportsLoading = useReportEditorStore(s => s.isDraftReportsLoading);
    const fetchDraftReports = useReportEditorStore(s => s.fetchDraftReports);
    const storeStartEditing = useReportEditorStore(s => s.startEditing);
    const storeStopEditing = useReportEditorStore(s => s.stopEditing);
    const upsertDraftInList = useReportEditorStore(s => s.upsertDraftInList);
    const removeDraftFromList = useReportEditorStore(s => s.removeDraftFromList);
    const pendingOpen = useReportEditorStore(s => s.pendingOpen);
    const clearPendingOpen = useReportEditorStore(s => s.clearPendingOpen);

    // ── Local UI state ───────────────────────────────────────────────────────
    const [panel, setPanel] = useState<Panel>('clips');
    const [summaryCount, setSummaryCount] = useState(0);
    const [selectedCompanyIdx, setSelectedCompanyIdx] = useState(0);
    const selectedCompany = companies[selectedCompanyIdx] ?? null;
    const [reportStatus, setReportStatus] = useState<'draft' | 'published'>('draft');
    const [outlineOpen, setOutlineOpen] = useState(false);
    const [focusMode, setFocusMode] = useState(false);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [emailOpen, setEmailOpen] = useState(false);
    const [linkOpen, setLinkOpen] = useState(false);
    const [linkUrl, setLinkUrl] = useState('');
    const [busy, setBusy] = useState<null | 'version' | 'pdf' | 'email' | 'publish'>(null);
    const [ai, setAi] = useState<AiSuggestion | null>(null);
    const [toast, setToast] = useState<string | null>(null);
    const [stats, setStats] = useState({ words: 0, chars: 0 });

    const fileInputRef = useRef<HTMLInputElement>(null);
    const toastTimer = useRef<number | undefined>(undefined);
    const saveTimer = useRef<number | undefined>(undefined);
    const inFlight = useRef<Promise<ReportResponse | null> | null>(null);
    const dirtyRef = useRef(false);
    const hadFocus = useRef(false);
    const usedSessionIds = useRef<Set<string>>(new Set());
    const aiReq = useRef<AiRequest | null>(null);
    const aiSeq = useRef(0);
    const sidebarBeforeFocus = useRef(false);

    const showToast = useCallback((message: string) => {
        setToast(message);
        window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(null), 3200);
    }, []);
    const toastRef = useRef(showToast);
    toastRef.current = showToast;

    const {
        collapsed: sidebarCollapsed,
        setCollapsed: setSidebarCollapsed,
        width: sidebarWidth,
        resizeHandleRef,
        handleResizeMouseDown,
    } = useResizableSidebar({ defaultWidth: 300, min: 240, max: 460 });

    // Bumped on every transaction so toolbar active/disabled state follows the cursor.
    const [, forceRerender] = useState(0);

    // ── Editor ───────────────────────────────────────────────────────────────
    const scheduleSaveRef = useRef<() => void>(() => {});

    const editor = useEditor({
        extensions: buildExtensions({
            upload: async (file) => {
                toastRef.current('Uploading image…');
                const url = await reportApi.uploadImage(file, file.name);
                toastRef.current('Image added');
                return url;
            },
            onError: (m) => toastRef.current(m),
        }),
        content: storedEditorHtml || '',
        onCreate: ({ editor: e }) => setStats({ words: countWords(e.getText()), chars: e.getText().length }),
        onUpdate: ({ editor: e }) => {
            setStoredEditorHtml(e.getHTML());
            setStats({ words: countWords(e.getText()), chars: e.getText().length });
            scheduleSaveRef.current();
        },
        onFocus: () => { hadFocus.current = true; },
        onTransaction: ({ transaction }) => {
            // Keep the range an AI suggestion applies to in step with edits made while it was being written.
            const req = aiReq.current;
            if (req && transaction.docChanged) {
                req.from = transaction.mapping.map(req.from, -1);
                req.to = transaction.mapping.map(req.to, 1);
            }
            forceRerender(n => n + 1);
        },
    }, []);

    // ── Saving ───────────────────────────────────────────────────────────────
    /** Save the editor to the server. `snapshot` (explicit save) also adds a version to history. */
    const persist = useCallback(async (snapshot: boolean): Promise<ReportResponse | null> => {
        if (!editor || !userId) return null;
        // One save at a time: a second request waits for the first, then saves whatever is current.
        if (inFlight.current) await inFlight.current.catch(() => null);

        const run = async (): Promise<ReportResponse | null> => {
            const st = useReportEditorStore.getState();
            const html = editor.isEmpty ? '' : editor.getHTML();
            if (!st.editingReportId && !html && !st.title.trim()) {
                dirtyRef.current = false;
                setSaveState('idle');
                return null;
            }
            dirtyRef.current = false;
            setSaveState('saving');
            const company = selectedCompany ?? { name: projectName, ticker: '' };
            const imageUrls = Array.from(html.matchAll(/<img[^>]+src="([^"]+)"/g)).map(m => m[1]);
            const payload = {
                title: st.title.trim(),
                company_name: company.name,
                ticker: company.ticker || undefined,
                content_html: html,
                image_urls: [...new Set(imageUrls)],
                source_session_ids: [...usedSessionIds.current],
            };
            try {
                let report: ReportResponse;
                if (st.editingReportId) {
                    report = await reportApi.updateReport(st.editingReportId, userId, payload, { autosave: !snapshot });
                } else {
                    report = await reportApi.createReport({ user_id: userId, portfolio_id: portfolioId, ...payload });
                    // Attach without touching the title/content the analyst may have typed meanwhile.
                    useReportEditorStore.setState({
                        editingReportId: report.id,
                        savedReportId: report.id,
                        editingReportLabel: report.title || report.company_name,
                    });
                }
                setReportStatus(report.status);
                upsertDraftInList(report);
                setSaveState(dirtyRef.current ? 'dirty' : 'saved', report.updated_at);
                return report;
            } catch (e) {
                dirtyRef.current = true;
                setSaveState('error');
                if (snapshot) showToast(e instanceof Error ? e.message : 'Save failed');
                return null;
            }
        };

        const p = run();
        inFlight.current = p;
        try {
            return await p;
        } finally {
            if (inFlight.current === p) inFlight.current = null;
        }
    }, [editor, userId, selectedCompany, projectName, portfolioId, setSaveState, upsertDraftInList, showToast]);

    const scheduleSave = useCallback(() => {
        dirtyRef.current = true;
        setSaveState('dirty');
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => { void persist(false); }, AUTOSAVE_MS);
    }, [persist, setSaveState]);
    scheduleSaveRef.current = scheduleSave;

    /** Save now if anything is pending; resolves to the current report (or null if there's nothing to save). */
    const flush = useCallback(async (snapshot = false): Promise<ReportResponse | null> => {
        window.clearTimeout(saveTimer.current);
        if (snapshot || dirtyRef.current) return persist(snapshot);
        if (inFlight.current) await inFlight.current.catch(() => null);
        const id = useReportEditorStore.getState().editingReportId;
        return id ? ({ id } as ReportResponse) : null;
    }, [persist]);

    // Warn before closing the tab with unsaved work; save on unmount.
    useEffect(() => {
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            if (dirtyRef.current) { e.preventDefault(); e.returnValue = ''; }
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => {
            window.removeEventListener('beforeunload', onBeforeUnload);
            if (dirtyRef.current) void persist(false);
        };
    }, [persist]);

    // ── Loading data ─────────────────────────────────────────────────────────
    useEffect(() => {
        if (!userId) return;
        void clipInit(userId, portfolioId);
        void fetchDraftReports(userId, projectId);
    }, [userId, projectId, portfolioId, clipInit, fetchDraftReports]);

    const loadReport = useCallback(async (report: ReportResponse, opts: { skipFlush?: boolean } = {}) => {
        if (!editor) return;
        if (!opts.skipFlush) await flush();
        storeStartEditing(report);
        setReportStatus(report.status);
        usedSessionIds.current = new Set(report.source_session_ids || []);
        const idx = companies.findIndex(c => c.name === report.company_name || (report.ticker && c.ticker === report.ticker));
        if (idx >= 0) setSelectedCompanyIdx(idx);

        let html = report.content_html
            ? report.content_html
            : report.content_markdown ? markdownToHtml(report.content_markdown) : '';
        // Legacy Markdown-only reports had images stripped from the body on save — put them back.
        if (!report.content_html) for (const url of report.image_urls) html += `<img src="${url}" />`;
        html = compactHtml(html);
        editor.commands.setContent(html, { emitUpdate: false, parseOptions: { preserveWhitespace: false } });
        setStoredEditorHtml(html);
        setStats({ words: countWords(editor.getText()), chars: editor.getText().length });
        dirtyRef.current = false;
        setAi(null);
        aiReq.current = null;
        setPanel('clips');
        showToast(`Opened “${report.title || report.company_name}”`);
    }, [editor, flush, storeStartEditing, companies, setStoredEditorHtml, showToast]);

    // A report handed over from My Reports
    useEffect(() => {
        if (!pendingOpen || !editor) return;
        if (pendingOpen.portfolio_id != null && String(pendingOpen.portfolio_id) !== projectId) return;
        const r = pendingOpen;
        clearPendingOpen();
        void loadReport(r);
    }, [pendingOpen, editor, projectId, clearPendingOpen, loadReport]);

    const startNewReport = async () => {
        await flush();
        storeStopEditing();
        usedSessionIds.current = new Set();
        setReportStatus('draft');
        editor?.commands.clearContent(false);
        setStats({ words: 0, chars: 0 });
        dirtyRef.current = false;
        setAi(null);
        editor?.commands.focus();
    };

    // ── Inserting content ────────────────────────────────────────────────────
    const insertHtml = useCallback((html: string, where: 'cursor' | 'end' = 'cursor') => {
        if (!editor || !html) return;
        const atEnd = where === 'end' || !hadFocus.current;
        (atEnd ? editor.chain().focus('end') : editor.chain().focus()).insertContent(sanitizeHtml(html)).run();
    }, [editor]);

    const insertClips = (items: DraftItem[], where: 'cursor' | 'end') => {
        const html = items.map(clipToHtml).join('');
        insertHtml(html, where);
        for (const i of items) if (i.session_id) usedSessionIds.current.add(i.session_id);
        showToast(items.length > 1 ? `${items.length} clips added` : 'Clip added');
    };

    const addNote = async (text: string) => {
        if (!userId) return;
        try {
            await clipAdd({
                user_id: userId, portfolio_id: portfolioId, item_type: 'text', content: text,
                html: markdownToHtml(text), source: 'note', label: text.split('\n')[0].slice(0, 48),
            });
        } catch {
            showToast('Couldn’t save the note — try again');
            throw new Error('note failed');
        }
    };

    const saveSelectionAsClip = async () => {
        if (!editor || !userId) return;
        const text = selectionText(editor).trim();
        if (!text) { showToast('Select some text to save as a clip'); return; }
        try {
            await clipAdd({
                user_id: userId, portfolio_id: portfolioId, item_type: 'text', content: text,
                html: selectionHtml(editor), source: 'note', label: text.slice(0, 48),
            });
            showToast('Saved to clips');
        } catch {
            showToast('Couldn’t save the clip — try again');
        }
    };

    const pickImage = () => fileInputRef.current?.click();
    const onImagePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file || !editor) return;
        try {
            showToast('Uploading image…');
            const src = await reportApi.uploadImage(file, file.name);
            editor.chain().focus().setImage({ src, alt: file.name }).run();
            showToast('Image added');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'Image upload failed');
        }
    };

    // ── Links ────────────────────────────────────────────────────────────────
    const openLink = () => {
        setLinkUrl(editor?.getAttributes('link').href ?? '');
        setLinkOpen(true);
    };
    const applyLink = (e: React.FormEvent) => {
        e.preventDefault();
        const url = linkUrl.trim();
        const chain = editor?.chain().focus().extendMarkRange('link');
        if (!url) chain?.unsetLink().run();
        else chain?.setLink({ href: /^(https?:|mailto:)/i.test(url) ? url : `https://${url}` }).run();
        setLinkOpen(false);
    };

    // ── Writing assist ───────────────────────────────────────────────────────
    const requestAi = useCallback(async (req: AiRequest) => {
        aiReq.current = req;
        setAi({ label: req.label, status: 'loading', mode: req.mode });
        try {
            const { html } = await reportApi.assist({
                action: req.action, html: req.html, instruction: req.instruction, context: req.context,
                title: useReportEditorStore.getState().title || undefined,
                company: selectedCompany?.name || projectName, portfolio_id: portfolioId,
            });
            if (aiReq.current?.seq !== req.seq) return; // superseded or cancelled
            setAi({ label: req.label, status: 'ready', mode: req.mode, html });
        } catch (e) {
            if (aiReq.current?.seq !== req.seq) return;
            setAi({ label: req.label, status: 'error', mode: req.mode, error: e instanceof Error ? e.message : 'The assistant didn’t respond. Try again.' });
        }
    }, [selectedCompany, projectName, portfolioId]);

    const runAssist = (action: AssistAction, instruction?: string) => {
        if (!editor) return;
        const { from, to } = editor.state.selection;
        const isContinue = action === 'continue';
        const label = action === 'custom' ? `“${instruction}”` : isContinue ? 'Continue writing' : (AI_ACTIONS.find(a => a.action === action)?.label ?? 'Suggestion');
        const before = editor.state.doc.textBetween(Math.max(0, from - 3000), from, '\n').trim();
        void requestAi({
            action, instruction, label,
            html: isContinue ? (before ? `<p>${before.replace(/[<&]/g, c => (c === '<' ? '&lt;' : '&amp;')).replace(/\n+/g, '</p><p>')}</p>` : '') : selectionHtml(editor),
            context: isContinue ? '' : surroundingText(editor),
            from, to, mode: isContinue ? 'insert' : 'replace', seq: ++aiSeq.current,
        });
    };

    const acceptAi = (below = false) => {
        const req = aiReq.current;
        if (!editor || !req || !ai?.html) return;
        if (req.mode === 'replace' && !below) {
            editor.chain().focus().insertContentAt({ from: req.from, to: req.to }, ai.html).run();
        } else {
            editor.chain().focus().insertContentAt(afterBlock(editor, req.to), ai.html).run();
        }
        aiReq.current = null;
        setAi(null);
    };

    const discardAi = () => { aiReq.current = null; setAi(null); };
    const retryAi = () => { const r = aiReq.current; if (r) void requestAi({ ...r, seq: ++aiSeq.current }); };

    // ── Report actions ───────────────────────────────────────────────────────
    const saveVersion = async () => {
        setBusy('version');
        const r = await flush(true);
        setBusy(null);
        if (r) showToast('Version saved');
        else if (!editingReportId) showToast('Write something first');
    };

    const downloadPdf = async () => {
        setBusy('pdf');
        try {
            const r = await flush();
            if (!r) { showToast('Write something first'); return; }
            const name = (useReportEditorStore.getState().title || selectedCompany?.name || 'report').replace(/[^\w.-]+/g, '_');
            await reportApi.downloadPdf(r.id, `${name}.pdf`);
        } catch (e) {
            showToast(e instanceof Error ? e.message : 'PDF download failed');
        } finally {
            setBusy(null);
        }
    };

    const openEmail = async () => {
        setBusy('email');
        const r = await flush();
        setBusy(null);
        if (!r) { showToast('Write something first'); return; }
        setEmailOpen(true);
    };

    const togglePublish = async () => {
        if (!userId) return;
        setBusy('publish');
        try {
            const r = await flush();
            if (!r) { showToast('Write something first'); return; }
            const next = reportStatus === 'published'
                ? await reportApi.unpublishReport(r.id, userId)
                : await reportApi.publishReport(r.id, userId);
            setReportStatus(next.status);
            upsertDraftInList(next);
            showToast(next.status === 'published' ? 'Published to the repository' : 'Moved back to drafts');
        } catch (e) {
            showToast(e instanceof Error ? e.message : 'That didn’t work — try again');
        } finally {
            setBusy(null);
        }
    };

    const duplicateDraft = async (r: ReportResponse) => {
        try {
            const copy = await reportApi.duplicateReport(r.id);
            upsertDraftInList(copy);
            showToast('Draft duplicated');
        } catch {
            showToast('Couldn’t duplicate — try again');
        }
    };

    const deleteDraft = async (r: ReportResponse) => {
        if (!userId) return;
        try {
            await reportApi.deleteReport(r.id, userId);
            removeDraftFromList(r.id);
            if (useReportEditorStore.getState().editingReportId === r.id) {
                dirtyRef.current = false;
                window.clearTimeout(saveTimer.current);
                storeStopEditing();
                editor?.commands.clearContent(false);
            }
            showToast('Draft deleted');
        } catch {
            showToast('Couldn’t delete — try again');
        }
    };

    const toggleFocus = () => {
        setFocusMode(f => {
            if (!f) { sidebarBeforeFocus.current = sidebarCollapsed; setSidebarCollapsed(true); }
            else setSidebarCollapsed(sidebarBeforeFocus.current);
            return !f;
        });
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        const mod = e.metaKey || e.ctrlKey;
        if (!mod) return;
        const k = e.key.toLowerCase();
        if (k === 's' && !e.shiftKey) { e.preventDefault(); void saveVersion(); }
        else if (k === 'k') { e.preventDefault(); openLink(); }
        else if (k === 'f' && e.shiftKey) { e.preventDefault(); toggleFocus(); }
    };

    // ── Derived ──────────────────────────────────────────────────────────────
    const saveLabel = useMemo(() => {
        switch (saveState) {
            case 'saving': return 'Saving…';
            case 'dirty': return 'Unsaved changes';
            case 'error': return 'Not saved';
            case 'saved': return lastSavedAt
                ? `Saved ${new Date(lastSavedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
                : 'Saved';
            default: return editingReportId ? 'Saved' : 'Draft saves as you type';
        }
    }, [saveState, lastSavedAt, editingReportId]);

    const readMins = Math.max(1, Math.round(stats.words / 220));

    return (
        <div className={`creation${focusMode ? ' creation--focus' : ''}`} onKeyDown={onKeyDown}>
            <ResizableSidebar
                collapsed={sidebarCollapsed}
                width={sidebarWidth}
                onExpand={() => setSidebarCollapsed(false)}
                onCollapse={() => setSidebarCollapsed(true)}
                resizeHandleRef={resizeHandleRef}
                onResizeMouseDown={handleResizeMouseDown}
                className="creation__sidebar"
            >
                <div className="side-switch" role="tablist" aria-label="Research for your report">
                    {([
                        ['clips', 'Clips', clipItems.length],
                        ['summaries', 'Summaries', summaryCount],
                        ['drafts', 'Drafts', draftReports.length],
                    ] as const).map(([key, label, n]) => (
                        <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={panel === key}
                            className={`side-switch__btn${panel === key ? ' side-switch__btn--active' : ''}`}
                            onClick={() => { setPanel(key); if (key === 'drafts' && userId) void fetchDraftReports(userId, projectId); }}
                        >
                            {label}
                            {n > 0 && <span className="side-switch__count">{n}</span>}
                        </button>
                    ))}
                </div>

                {panel === 'clips' && (
                    <ClipPanel
                        items={clipItems}
                        loading={clipIsLoading}
                        onInsert={insertClips}
                        onRemove={id => { void clipRemove(id).catch(() => showToast('Couldn’t remove the clip')); }}
                        onRename={async (id, label) => { try { await clipUpdate(id, { label }); } catch { showToast('Couldn’t rename the clip'); } }}
                        onReorder={ids => { void clipReorder(ids); }}
                        onAddNote={addNote}
                        onClearAll={() => { if (window.confirm('Remove every clip in this portfolio? Your report is not affected.')) void clipClearAll(); }}
                    />
                )}
                {/* Kept mounted so the Summaries count stays current */}
                <div className={`side-panel-slot${panel === 'summaries' ? '' : ' side-panel-slot--hidden'}`}>
                    {userId && (
                        <SummariesPanel
                            userId={userId}
                            projectId={projectId}
                            onInsert={md => { insertHtml(markdownToHtml(md)); showToast('Summary added'); }}
                            showToast={showToast}
                            onCountChange={setSummaryCount}
                        />
                    )}
                </div>
                {panel === 'drafts' && (
                    <DraftsPanel
                        drafts={draftReports}
                        loading={isDraftReportsLoading}
                        editingId={editingReportId}
                        onOpen={r => { void loadReport(r); }}
                        onNew={() => { void startNewReport(); }}
                        onDuplicate={duplicateDraft}
                        onDelete={deleteDraft}
                    />
                )}
            </ResizableSidebar>

            <main className="creation__main">
                <EditorToolbar
                    editor={editor}
                    onLink={openLink}
                    onPickImage={pickImage}
                    outlineOpen={outlineOpen}
                    onToggleOutline={() => setOutlineOpen(o => !o)}
                    focusMode={focusMode}
                    onToggleFocus={toggleFocus}
                />

                <div className="creation__docbar">
                    <div className="creation__docbar-left">
                        {companies.length > 1 && (
                            <select
                                className="creation__company-select"
                                value={selectedCompanyIdx}
                                onChange={e => { setSelectedCompanyIdx(Number(e.target.value)); scheduleSave(); }}
                                aria-label="Company this report covers"
                            >
                                {companies.map((c, i) => <option key={c.id} value={i}>{c.ticker || c.name}</option>)}
                            </select>
                        )}
                        <span className={`creation__status-chip creation__status-chip--${reportStatus}`}>
                            {reportStatus === 'published' ? 'Published' : 'Draft'}
                        </span>
                        <span className={`creation__save-state creation__save-state--${saveState}`} aria-live="polite">
                            {saveState === 'saving' && <span className="spinner spinner--small" />}
                            {saveLabel}
                            {saveState === 'error' && <button type="button" className="creation__link-btn" onClick={() => { void persist(false); }}>Retry</button>}
                        </span>
                    </div>
                    <div className="creation__docbar-right">
                        <button type="button" className="creation__ghost-btn" onClick={startNewReport} title="Start a new report">
                            <Icon name="plus" size={14} /> New
                        </button>
                        {editingReportId && (
                            <button type="button" className="creation__ghost-btn" onClick={async () => { await flush(); setHistoryOpen(true); }} title="See and restore earlier versions">
                                <Icon name="history" size={14} /> History
                            </button>
                        )}
                        <button type="button" className="creation__ghost-btn" onClick={saveVersion} disabled={busy !== null} title="Save a version you can come back to (⌘S)">
                            <Icon name="save" size={14} /> {busy === 'version' ? 'Saving…' : 'Save version'}
                        </button>
                        <button type="button" className="creation__ghost-btn" onClick={downloadPdf} disabled={busy !== null} title="Download as PDF">
                            <Icon name="download" size={14} /> {busy === 'pdf' ? 'Preparing…' : 'PDF'}
                        </button>
                        <button type="button" className="creation__ghost-btn" onClick={openEmail} disabled={busy !== null} title="Email this report">
                            <Icon name="mail" size={14} /> Email
                        </button>
                        <button type="button" className="creation__export-btn" onClick={togglePublish} disabled={busy !== null}>
                            <Icon name="publish" size={14} />
                            {busy === 'publish' ? 'Working…' : reportStatus === 'published' ? 'Unpublish' : 'Publish'}
                        </button>
                    </div>
                </div>

                <div className="creation__workspace">
                    {outlineOpen && editor && <Outline editor={editor} />}
                    <div className="creation__editor-container">
                        <div className="creation__editor">
                            <input
                                className="creation__title-input"
                                value={title}
                                onChange={e => { setTitle(e.target.value); scheduleSave(); }}
                                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); editor?.commands.focus('start'); } }}
                                placeholder="Untitled report"
                                aria-label="Report title"
                                maxLength={300}
                            />
                            <p className="creation__editor-subtitle">
                                {(selectedCompany?.name || projectName)}{selectedCompany?.ticker && selectedCompany.ticker !== selectedCompany.name ? ` · ${selectedCompany.ticker}` : ''} · Research report
                            </p>
                            {editor && (
                                <>
                                    <SelectionMenu editor={editor} onAssist={runAssist} onSaveAsClip={saveSelectionAsClip} onLink={openLink} aiBusy={ai?.status === 'loading'} />
                                    <InsertMenu editor={editor} onPickImage={pickImage} onDraftWithAi={() => runAssist('continue')} aiBusy={ai?.status === 'loading'} />
                                </>
                            )}
                            <EditorContent editor={editor} className="creation__editor-content creation__editor-content--html" />
                        </div>
                    </div>
                    {ai && (
                        <AiResultCard
                            suggestion={ai}
                            onAccept={() => acceptAi(false)}
                            onInsertBelow={() => acceptAi(true)}
                            onRetry={retryAi}
                            onDiscard={discardAi}
                        />
                    )}
                </div>

                <footer className="creation__statusbar">
                    <span>{stats.words.toLocaleString()} words</span>
                    <span>{stats.chars.toLocaleString()} characters</span>
                    <span>~{readMins} min read</span>
                    <span className="creation__statusbar-hint">Select text for AI and formatting · drag clips in · paste images</span>
                </footer>
            </main>

            <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={onImagePicked} />

            {toast && <div className="creation__toast" role="status">{toast}</div>}

            <Modal isOpen={linkOpen} onClose={() => setLinkOpen(false)} title="Link" size="sm">
                <form onSubmit={applyLink} className="creation__link-form">
                    <label htmlFor="creation-link-url">Address</label>
                    <input id="creation-link-url" autoFocus value={linkUrl} onChange={e => setLinkUrl(e.target.value)} placeholder="https://…" />
                    <div className="creation__dialog-footer">
                        {editor?.isActive('link') && (
                            <button type="button" className="creation__dialog-cancel" onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); setLinkOpen(false); }}>
                                Remove link
                            </button>
                        )}
                        <button type="submit" className="creation__dialog-proceed">{linkUrl.trim() ? 'Apply link' : 'Remove link'}</button>
                    </div>
                </form>
            </Modal>

            {editingReportId && (
                <VersionHistory
                    reportId={editingReportId}
                    isOpen={historyOpen}
                    onClose={() => setHistoryOpen(false)}
                    onRestored={r => { void loadReport(r, { skipFlush: true }); showToast('Version restored'); }}
                />
            )}

            <EmailReportDialog
                isOpen={emailOpen}
                onClose={() => setEmailOpen(false)}
                reportId={editingReportId}
                reportTitle={title.trim() || selectedCompany?.name || projectName}
            />
        </div>
    );
};

export default Creation;
