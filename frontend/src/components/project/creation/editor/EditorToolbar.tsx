import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { Tooltip, TooltipTrigger, TooltipContent } from '../../../ui';
import { cssVar } from '../../../../lib/cssVar';
import { Icon, type IconName } from './icons';
import { isolateSelectedText } from './isolateSelection';

// Swatches of the report editor. The picked value is written into the report, so they are fixed document tokens
// (--color-doc-ink-*, --color-doc-mark-* in index.css), not theme colours.
const docColors = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => cssVar(`${prefix}${i + 1}`));
const FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '28px', '32px', '40px'];

type BlockType = 'p' | 'h1' | 'h2' | 'h3' | 'quote' | 'code';
const BLOCK_LABELS: Record<BlockType, string> = {
    p: 'Body text', h1: 'Title', h2: 'Heading', h3: 'Subheading', quote: 'Quote', code: 'Code',
};

function currentBlock(editor: Editor): BlockType {
    if (editor.isActive('heading', { level: 1 })) return 'h1';
    if (editor.isActive('heading', { level: 2 })) return 'h2';
    if (editor.isActive('heading', { level: 3 })) return 'h3';
    if (editor.isActive('blockquote')) return 'quote';
    if (editor.isActive('codeBlock')) return 'code';
    return 'p';
}

function setBlock(editor: Editor, block: BlockType) {
    // Style just the selected text, not the whole paragraph it sits in
    if (block !== currentBlock(editor) && !editor.isActive('blockquote') && !editor.isActive('codeBlock')) isolateSelectedText(editor);
    const chain = editor.chain().focus();
    // Leave quote / code first so switching between block kinds doesn't nest them
    if (editor.isActive('blockquote') && block !== 'quote') chain.lift('blockquote');
    if (editor.isActive('codeBlock') && block !== 'code') chain.setParagraph();
    switch (block) {
        case 'p': chain.setParagraph().run(); break;
        case 'h1': chain.setHeading({ level: 1 }).run(); break;
        case 'h2': chain.setHeading({ level: 2 }).run(); break;
        case 'h3': chain.setHeading({ level: 3 }).run(); break;
        case 'quote': if (!editor.isActive('blockquote')) chain.setParagraph().setBlockquote().run(); else chain.run(); break;
        case 'code': chain.setCodeBlock().run(); break;
    }
}

interface ToolbarButtonProps {
    label: string;
    shortcut?: string;
    onClick: () => void;
    children: React.ReactNode;
    active?: boolean;
    wide?: boolean;
    disabled?: boolean;
}

export function ToolbarButton({ label, shortcut, onClick, children, active, wide, disabled }: ToolbarButtonProps) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <button
                    type="button"
                    className={`creation__toolbar-btn${wide ? ' creation__toolbar-btn--wide' : ''}${active ? ' creation__toolbar-btn--active' : ''}`}
                    onClick={onClick}
                    disabled={disabled}
                    aria-label={label}
                    aria-pressed={active}
                >
                    {children}
                </button>
            </TooltipTrigger>
            <TooltipContent>{label}{shortcut && <kbd className="creation__kbd">{shortcut}</kbd>}</TooltipContent>
        </Tooltip>
    );
}

function IconBtn(props: Omit<ToolbarButtonProps, 'children'> & { icon: IconName }) {
    const { icon, ...rest } = props;
    return <ToolbarButton {...rest}><Icon name={icon} /></ToolbarButton>;
}

interface ColorPopoverProps {
    label: string;
    colors: string[];
    onPick: (color: string) => void;
    onClear?: () => void;
    icon: React.ReactNode;
}

function ColorPopover({ label, colors, onPick, onClear, icon }: ColorPopoverProps) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onDocClick = (e: MouseEvent) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', onDocClick);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDocClick);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    return (
        <div className="creation__color-popover-wrap" ref={wrapRef}>
            <ToolbarButton label={label} onClick={() => setOpen(o => !o)}>{icon}</ToolbarButton>
            {open && (
                <div className="creation__color-popover">
                    {onClear && (
                        <button type="button" className="creation__color-clear" onClick={() => { onClear(); setOpen(false); }}>
                            Clear
                        </button>
                    )}
                    <div className="creation__color-swatches">
                        {colors.map(c => (
                            <button
                                key={c}
                                type="button"
                                className="creation__color-swatch"
                                style={{ backgroundColor: c }}
                                onClick={() => { onPick(c); setOpen(false); }}
                                aria-label={c}
                            />
                        ))}
                    </div>
                    <input
                        type="color"
                        className="creation__color-custom"
                        aria-label={`Custom ${label.toLowerCase()}`}
                        onChange={e => { onPick(e.target.value); setOpen(false); }}
                    />
                </div>
            )}
        </div>
    );
}

interface EditorToolbarProps {
    editor: Editor | null;
    onLink: () => void;
    onPickImage: () => void;
    outlineOpen: boolean;
    onToggleOutline: () => void;
    focusMode: boolean;
    onToggleFocus: () => void;
    right?: React.ReactNode;
}

export function EditorToolbar({ editor, onLink, onPickImage, outlineOpen, onToggleOutline, focusMode, onToggleFocus, right }: EditorToolbarProps) {
    const inTable = !!editor?.isActive('table');
    const inList = !!editor && (editor.isActive('bulletList') || editor.isActive('orderedList'));
    const block = editor ? currentBlock(editor) : 'p';

    return (
        <div className="creation__toolbar" role="toolbar" aria-label="Formatting">
            <div className="creation__toolbar-left">
                <IconBtn icon="undo" label="Undo" shortcut="⌘Z" disabled={!editor?.can().undo()} onClick={() => editor?.chain().focus().undo().run()} />
                <IconBtn icon="redo" label="Redo" shortcut="⌘⇧Z" disabled={!editor?.can().redo()} onClick={() => editor?.chain().focus().redo().run()} />
                <div className="creation__toolbar-divider" />
                <select
                    className="creation__toolbar-select creation__toolbar-select--block"
                    aria-label="Text style"
                    value={block}
                    onChange={e => editor && setBlock(editor, e.target.value as BlockType)}
                >
                    {(Object.keys(BLOCK_LABELS) as BlockType[]).map(b => <option key={b} value={b}>{BLOCK_LABELS[b]}</option>)}
                </select>
                <select
                    className="creation__toolbar-select"
                    aria-label="Font size"
                    value={editor?.getAttributes('textStyle').fontSize || ''}
                    onChange={(e) => {
                        const size = e.target.value;
                        if (size) editor?.chain().focus().setFontSize(size).run();
                        else editor?.chain().focus().unsetFontSize().run();
                    }}
                >
                    <option value="">Size</option>
                    {FONT_SIZES.map(size => <option key={size} value={size}>{parseInt(size, 10)}</option>)}
                </select>
                <div className="creation__toolbar-divider" />
                <ToolbarButton label="Bold" shortcut="⌘B" active={editor?.isActive('bold')} onClick={() => editor?.chain().focus().toggleBold().run()}><strong>B</strong></ToolbarButton>
                <ToolbarButton label="Italic" shortcut="⌘I" active={editor?.isActive('italic')} onClick={() => editor?.chain().focus().toggleItalic().run()}><em>I</em></ToolbarButton>
                <ToolbarButton label="Underline" shortcut="⌘U" active={editor?.isActive('underline')} onClick={() => editor?.chain().focus().toggleUnderline().run()}><span style={{ textDecoration: 'underline' }}>U</span></ToolbarButton>
                <ToolbarButton label="Strikethrough" shortcut="⌘⇧S" active={editor?.isActive('strike')} onClick={() => editor?.chain().focus().toggleStrike().run()}><span style={{ textDecoration: 'line-through' }}>S</span></ToolbarButton>
                <ColorPopover
                    label="Text color"
                    colors={docColors('--color-doc-ink-', 8)}
                    onPick={(c) => editor?.chain().focus().setColor(c).run()}
                    onClear={() => editor?.chain().focus().unsetColor().run()}
                    icon={<span style={{ fontWeight: 700 }}>A</span>}
                />
                <ColorPopover
                    label="Highlight"
                    colors={docColors('--color-doc-mark-', 6)}
                    onPick={(c) => editor?.chain().focus().toggleHighlight({ color: c }).run()}
                    onClear={() => editor?.chain().focus().unsetHighlight().run()}
                    icon={<Icon name="highlight" />}
                />
                <IconBtn icon="clearFormat" label="Clear formatting" onClick={() => editor?.chain().focus().unsetAllMarks().clearNodes().run()} />
                <div className="creation__toolbar-divider" />
                <IconBtn icon="alignLeft" label="Align left" shortcut="⌘⇧L" active={editor?.isActive({ textAlign: 'left' })} onClick={() => editor?.chain().focus().setTextAlign('left').run()} />
                <IconBtn icon="alignCenter" label="Align center" shortcut="⌘⇧E" active={editor?.isActive({ textAlign: 'center' })} onClick={() => editor?.chain().focus().setTextAlign('center').run()} />
                <IconBtn icon="alignRight" label="Align right" shortcut="⌘⇧R" active={editor?.isActive({ textAlign: 'right' })} onClick={() => editor?.chain().focus().setTextAlign('right').run()} />
                <IconBtn icon="alignJustify" label="Justify" shortcut="⌘⇧J" active={editor?.isActive({ textAlign: 'justify' })} onClick={() => editor?.chain().focus().setTextAlign('justify').run()} />
                <div className="creation__toolbar-divider" />
                <IconBtn icon="bulletList" label="Bulleted list" shortcut="⌘⇧8" active={editor?.isActive('bulletList')} onClick={() => { if (!editor) return; if (!editor.isActive('bulletList')) isolateSelectedText(editor); editor.chain().focus().toggleBulletList().run(); }} />
                <IconBtn icon="orderedList" label="Numbered list" shortcut="⌘⇧7" active={editor?.isActive('orderedList')} onClick={() => { if (!editor) return; if (!editor.isActive('orderedList')) isolateSelectedText(editor); editor.chain().focus().toggleOrderedList().run(); }} />
                {inList && (
                    <>
                        <IconBtn icon="outdent" label="Decrease indent" shortcut="⇧Tab" disabled={!editor?.can().liftListItem('listItem')} onClick={() => editor?.chain().focus().liftListItem('listItem').run()} />
                        <IconBtn icon="indent" label="Increase indent" shortcut="Tab" disabled={!editor?.can().sinkListItem('listItem')} onClick={() => editor?.chain().focus().sinkListItem('listItem').run()} />
                    </>
                )}
                <div className="creation__toolbar-divider" />
                <IconBtn icon="link" label="Link" shortcut="⌘K" active={editor?.isActive('link')} onClick={onLink} />
                <IconBtn icon="image" label="Insert image" onClick={onPickImage} />
                <IconBtn icon="table" label="Insert table" onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
                <IconBtn icon="divider" label="Divider" onClick={() => editor?.chain().focus().setHorizontalRule().run()} />
                <IconBtn icon="code" label="Inline code" shortcut="⌘E" active={editor?.isActive('code')} onClick={() => editor?.chain().focus().toggleCode().run()} />
                {inTable && (
                    <>
                        <div className="creation__toolbar-divider" />
                        <span className="creation__toolbar-group-label">Table</span>
                        <ToolbarButton wide label="Add row above" onClick={() => editor?.chain().focus().addRowBefore().run()}>↑Row</ToolbarButton>
                        <ToolbarButton wide label="Add row below" onClick={() => editor?.chain().focus().addRowAfter().run()}>↓Row</ToolbarButton>
                        <ToolbarButton wide label="Add column left" onClick={() => editor?.chain().focus().addColumnBefore().run()}>←Col</ToolbarButton>
                        <ToolbarButton wide label="Add column right" onClick={() => editor?.chain().focus().addColumnAfter().run()}>→Col</ToolbarButton>
                        <ToolbarButton wide label="Delete row" onClick={() => editor?.chain().focus().deleteRow().run()}>−Row</ToolbarButton>
                        <ToolbarButton wide label="Delete column" onClick={() => editor?.chain().focus().deleteColumn().run()}>−Col</ToolbarButton>
                        <ToolbarButton wide label="Merge or split cells" disabled={!editor?.can().mergeOrSplit()} onClick={() => editor?.chain().focus().mergeOrSplit().run()}>Merge</ToolbarButton>
                        <ToolbarButton wide label="Toggle header row" onClick={() => editor?.chain().focus().toggleHeaderRow().run()}>Header</ToolbarButton>
                        <IconBtn icon="trash" label="Delete table" onClick={() => editor?.chain().focus().deleteTable().run()} />
                    </>
                )}
                <div className="creation__toolbar-divider" />
                <IconBtn icon="outline" label={outlineOpen ? 'Hide outline' : 'Show outline'} active={outlineOpen} onClick={onToggleOutline} />
                <IconBtn icon="focus" label={focusMode ? 'Exit focus mode' : 'Focus mode'} shortcut="⌘⇧F" active={focusMode} onClick={onToggleFocus} />
            </div>
            {right && <div className="creation__toolbar-right">{right}</div>}
        </div>
    );
}
