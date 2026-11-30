import type { Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';

/**
 * Block styles (heading, quote, list, code) apply to a whole paragraph. When only part of a paragraph is selected,
 * split the selected text into its own paragraph first, so the style lands on just that text — which is what an
 * analyst means when they select a phrase and pick "Heading".
 * Does nothing for an empty selection, a selection spanning several blocks, or one covering the whole block.
 */
export function isolateSelectedText(editor: Editor): void {
    const { state } = editor;
    const { from, to, empty, $from, $to } = state.selection;
    if (empty || !$from.sameParent($to) || !$from.parent.isTextblock) return;
    const start = $from.start();
    const end = $from.end();
    if (from === start && to === end) return;

    const tr = state.tr;
    let a = from;
    let b = to;
    // Drop the spaces at the cut points so neither neighbour is left with a stray leading/trailing space
    const isSpace = (p: number) => /^\s$/.test(tr.doc.textBetween(p, p + 1));
    let n = 0;
    while (b + n < end && isSpace(b + n)) n++;
    if (n) tr.delete(b, b + n);
    let m = 0;
    while (a - m > start && isSpace(a - m - 1)) m++;
    if (m) { tr.delete(a - m, a); a -= m; b -= m; }
    const blockEnd = end - n - m;
    const blockStart = start;
    if (b < blockEnd) tr.split(b);              // split after the selection first: positions before it don't move
    if (a > blockStart) { tr.split(a); a += 2; b += 2; }  // a split adds a close + open token before the selection
    tr.setSelection(TextSelection.create(tr.doc, a, b));
    editor.view.dispatch(tr);
}
