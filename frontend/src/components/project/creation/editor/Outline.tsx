import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/react';

interface Heading { level: number; text: string; pos: number }

function readHeadings(editor: Editor): Heading[] {
    const out: Heading[] = [];
    editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
            out.push({ level: node.attrs.level as number, text: node.textContent.trim(), pos });
            return false;
        }
        return node.type.name !== 'table'; // don't descend into tables
    });
    return out;
}

/** The report's headings; click one to jump there. Follows the document as it changes. */
export function Outline({ editor }: { editor: Editor }) {
    const [headings, setHeadings] = useState<Heading[]>(() => readHeadings(editor));

    useEffect(() => {
        const update = () => setHeadings(readHeadings(editor));
        editor.on('update', update);
        return () => { editor.off('update', update); };
    }, [editor]);

    const jump = (pos: number) => {
        editor.chain().focus().setTextSelection(pos + 1).run();
        const dom = editor.view.nodeDOM(pos);
        if (dom instanceof HTMLElement) dom.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    return (
        <nav className="creation__outline" aria-label="Report outline">
            <div className="creation__outline-title">Outline</div>
            {headings.length === 0 ? (
                <p className="creation__outline-empty">Headings you add appear here. Use the Text style menu or type <kbd>##</kbd> then a space.</p>
            ) : (
                <ul>
                    {headings.map(h => (
                        <li key={h.pos} style={{ paddingLeft: (h.level - 1) * 12 }}>
                            <button type="button" onClick={() => jump(h.pos)} className={`creation__outline-item creation__outline-item--h${h.level}`}>
                                {h.text || <em>Untitled heading</em>}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </nav>
    );
}
