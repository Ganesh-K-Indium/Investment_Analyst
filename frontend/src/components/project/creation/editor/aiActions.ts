import type { AssistAction } from '../../../../services/reportApi';

/** Writing-assist actions offered on a selection (labels shown in the menu and on the result card). */
export const AI_ACTIONS: { action: AssistAction; label: string; hint: string }[] = [
    { action: 'improve', label: 'Improve writing', hint: 'Clearer and tighter, same facts' },
    { action: 'shorten', label: 'Make shorter', hint: 'About half the length' },
    { action: 'expand', label: 'Expand', hint: 'More explanation, no new figures' },
    { action: 'professional', label: 'Research-note tone', hint: 'Formal, neutral' },
    { action: 'simplify', label: 'Simplify', hint: 'Plain language' },
    { action: 'bullets', label: 'Turn into bullets', hint: 'Key points as a list' },
    { action: 'summarize', label: 'Summarize', hint: '2–3 sentence summary' },
    { action: 'headline', label: 'Suggest a headline', hint: 'One short heading' },
    { action: 'fix', label: 'Fix spelling & grammar', hint: 'Nothing else changes' },
];

