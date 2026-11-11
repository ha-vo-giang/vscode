/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// agent-team: a first-run tour of the workbench controls (Settings, the chat view toggle, Feedback …). The window is
// dimmed except for one control at a time, with a card that says what it does. An extension cannot draw over the
// title bar or the status bar, so the Agent Team extension hands the steps to this command.

import { mainWindow } from '../../base/browser/window.js';
import { createStyleSheet } from '../../base/browser/domStylesheets.js';
import { DisposableStore } from '../../base/common/lifecycle.js';
import { CommandsRegistry } from '../../platform/commands/common/commands.js';
import { ILayoutService } from '../../platform/layout/browser/layoutService.js';

interface CoachStep { target: string; title: string; body: string }
interface CoachLabels { next: string; back: string; done: string; skip: string; stepOf: string }
type CoachResult = 'done' | 'skipped' | 'none';

const CSS = `
.agent-team-coach { position: fixed; inset: 0; z-index: 2600; }
.agent-team-coach-spot { position: fixed; border-radius: 8px; pointer-events: none;
	box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.58); outline: 2px solid var(--vscode-focusBorder); outline-offset: 0;
	transition: left 320ms cubic-bezier(0.22, 1, 0.36, 1), top 320ms cubic-bezier(0.22, 1, 0.36, 1), width 320ms cubic-bezier(0.22, 1, 0.36, 1), height 320ms cubic-bezier(0.22, 1, 0.36, 1); }
.agent-team-coach-spot::after { content: ''; position: absolute; inset: -2px; border-radius: inherit; border: 2px solid var(--vscode-focusBorder);
	animation: agent-team-coach-ring 1.6s ease-out infinite; }
@keyframes agent-team-coach-ring { from { opacity: 0.9; transform: scale(1); } to { opacity: 0; transform: scale(1.35); } }
.agent-team-coach-card { position: fixed; box-sizing: border-box; width: 300px; max-width: calc(100vw - 24px); padding: 14px 16px 12px;
	border: 1px solid var(--vscode-widget-border, var(--vscode-contrastBorder, transparent)); border-radius: 8px;
	color: var(--vscode-editorWidget-foreground, var(--vscode-foreground)); background: var(--vscode-editorWidget-background);
	box-shadow: 0 8px 28px var(--vscode-widget-shadow, rgba(0, 0, 0, 0.36)); font-size: 13px; line-height: 1.45;
	transition: left 320ms cubic-bezier(0.22, 1, 0.36, 1), top 320ms cubic-bezier(0.22, 1, 0.36, 1); animation: agent-team-coach-in 220ms ease-out both; }
@keyframes agent-team-coach-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
.agent-team-coach-card:focus { outline: none; }
.agent-team-coach-title { margin: 0 0 4px; font-weight: 600; font-size: 13px; }
.agent-team-coach-body { margin: 0; color: var(--vscode-descriptionForeground); }
.agent-team-coach-row { display: flex; align-items: center; gap: 6px; margin-top: 12px; }
.agent-team-coach-count { flex: 1; color: var(--vscode-descriptionForeground); font-size: 12px; font-variant-numeric: tabular-nums; }
.agent-team-coach-row button { height: 24px; padding: 0 10px; border: 1px solid var(--vscode-button-border, transparent); border-radius: 4px; font: inherit; font-size: 12px; cursor: pointer;
	color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
.agent-team-coach-row button:hover { background: var(--vscode-button-secondaryHoverBackground); }
.agent-team-coach-row button.primary { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
.agent-team-coach-row button.primary:hover { background: var(--vscode-button-hoverBackground); }
.agent-team-coach-row button.link { padding: 0 4px; border: 0; color: var(--vscode-textLink-foreground); background: transparent; }
.agent-team-coach-row button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
@media (prefers-reduced-motion: reduce) {
	.agent-team-coach-spot, .agent-team-coach-card { transition: none; animation: none; }
	.agent-team-coach-spot::after { animation: none; opacity: 0; }
}
`;

const PAD = 6;
const GAP = 12;
let open: Promise<CoachResult> | undefined;

function readSteps(value: unknown): CoachStep[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.filter((s): s is CoachStep => !!s && typeof s === 'object' && typeof s.target === 'string' && typeof s.title === 'string' && typeof s.body === 'string').slice(0, 12);
}

function readLabels(value: unknown): CoachLabels {
	const v = (value && typeof value === 'object' ? value : {}) as Partial<CoachLabels>;
	const text = (s: unknown, fallback: string) => typeof s === 'string' && s ? s : fallback;
	return { next: text(v.next, 'Next'), back: text(v.back, 'Back'), done: text(v.done, 'Done'), skip: text(v.skip, 'Skip tour'), stepOf: text(v.stepOf, '{0} / {1}') };
}

/** The first visible element for a step; a control hidden by the layout (or a closed part) skips its step. */
function find(selector: string): HTMLElement | undefined {
	let nodes: NodeListOf<HTMLElement>;
	try {
		nodes = mainWindow.document.querySelectorAll<HTMLElement>(selector);
	} catch {
		return undefined;
	}
	for (const node of nodes) {
		const box = node.getBoundingClientRect();
		if (box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < mainWindow.innerHeight && box.left < mainWindow.innerWidth) {
			return node;
		}
	}
	return undefined;
}

function show(container: HTMLElement, steps: CoachStep[], labels: CoachLabels): Promise<CoachResult> {
	const shown = steps.filter((s) => find(s.target));
	if (!shown.length) {
		return Promise.resolve('none');
	}
	const doc = mainWindow.document;
	const store = new DisposableStore();
	createStyleSheet(doc.head, (style) => { style.textContent = CSS; }, store);
	const root = doc.createElement('div');
	root.className = 'agent-team-coach';
	root.setAttribute('data-testid', 'agent-team-coach');
	const spot = doc.createElement('div');
	spot.className = 'agent-team-coach-spot';
	const card = doc.createElement('div');
	card.className = 'agent-team-coach-card';
	card.tabIndex = -1;
	card.setAttribute('role', 'dialog');
	card.setAttribute('aria-modal', 'true');
	const title = doc.createElement('h2');
	title.className = 'agent-team-coach-title';
	title.id = 'agent-team-coach-title';
	const body = doc.createElement('p');
	body.className = 'agent-team-coach-body';
	card.setAttribute('aria-labelledby', title.id);
	const row = doc.createElement('div');
	row.className = 'agent-team-coach-row';
	const count = doc.createElement('span');
	count.className = 'agent-team-coach-count';
	const skip = doc.createElement('button');
	skip.className = 'link';
	skip.textContent = labels.skip;
	skip.setAttribute('data-testid', 'agent-team-coach-skip');
	const back = doc.createElement('button');
	back.textContent = labels.back;
	back.setAttribute('data-testid', 'agent-team-coach-back');
	const next = doc.createElement('button');
	next.className = 'primary';
	next.setAttribute('data-testid', 'agent-team-coach-next');
	row.append(count, skip, back, next);
	card.append(title, body, row);
	root.append(spot, card);
	// Inside the workbench: its theme variables and font apply, and it stacks above the webview overlays there.
	container.appendChild(root);
	const previousFocus = doc.activeElement as HTMLElement | null;

	let index = 0;
	const place = () => {
		const step = shown[index];
		const target = find(step.target);
		if (!target) {
			return;
		}
		const box = target.getBoundingClientRect();
		const w = mainWindow.innerWidth;
		const h = mainWindow.innerHeight;
		spot.style.left = `${box.left - PAD}px`;
		spot.style.top = `${box.top - PAD}px`;
		spot.style.width = `${box.width + PAD * 2}px`;
		spot.style.height = `${box.height + PAD * 2}px`;
		const cardBox = card.getBoundingClientRect();
		// Below the control when it fits (title bar), above it otherwise (status bar); kept inside the window.
		const below = box.bottom + PAD + GAP;
		const top = below + cardBox.height <= h - 8 ? below : Math.max(8, box.top - PAD - GAP - cardBox.height);
		const left = Math.min(Math.max(8, box.left + box.width / 2 - cardBox.width / 2), w - cardBox.width - 8);
		card.style.top = `${top}px`;
		card.style.left = `${left}px`;
	};
	const render = () => {
		const step = shown[index];
		title.textContent = step.title;
		body.textContent = step.body;
		count.textContent = labels.stepOf.replace('{0}', String(index + 1)).replace('{1}', String(shown.length));
		back.style.visibility = index > 0 ? 'visible' : 'hidden';
		next.textContent = index === shown.length - 1 ? labels.done : labels.next;
		root.setAttribute('data-step', String(index));
		place();
		next.focus();
	};

	return new Promise<CoachResult>((resolve) => {
		const close = (result: CoachResult) => {
			store.dispose();
			root.remove();
			previousFocus?.focus?.();
			resolve(result);
		};
		const go = (delta: number) => {
			const to = index + delta;
			if (to >= shown.length) {
				close('done');
				return;
			}
			if (to < 0) {
				return;
			}
			index = to;
			render();
		};
		next.addEventListener('click', () => go(1));
		back.addEventListener('click', () => go(-1));
		skip.addEventListener('click', () => close('skipped'));
		// The dimmed window is not clickable while the tour runs; a click there moves on, as Next does.
		root.addEventListener('mousedown', (e) => { if (!card.contains(e.target as Node)) { e.preventDefault(); e.stopPropagation(); } }, true);
		root.addEventListener('click', (e) => { if (!card.contains(e.target as Node)) { e.stopPropagation(); go(1); } }, true);
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close('skipped'); }
			else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); go(1); }
			else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); go(-1); }
			else if (e.key === 'Tab') {
				// Focus stays on the card's buttons.
				const buttons = [skip, ...(index > 0 ? [back] : []), next];
				const at = buttons.indexOf(doc.activeElement as HTMLButtonElement);
				e.preventDefault();
				buttons[(at + (e.shiftKey ? buttons.length - 1 : 1)) % buttons.length].focus();
			}
		};
		mainWindow.addEventListener('keydown', onKey, true);
		store.add({ dispose: () => mainWindow.removeEventListener('keydown', onKey, true) });
		const onResize = () => place();
		mainWindow.addEventListener('resize', onResize);
		store.add({ dispose: () => mainWindow.removeEventListener('resize', onResize) });
		render();
		// The card's size is known only once it is in the page: place it again on the next frame.
		mainWindow.requestAnimationFrame(() => place());
	});
}

CommandsRegistry.registerCommand('_agentTeam.showCoachMarks', (accessor, steps: unknown, labels: unknown): Promise<CoachResult> => {
	if (open) {
		return open;
	}
	open = show(accessor.get(ILayoutService).mainContainer, readSteps(steps), readLabels(labels)).finally(() => { open = undefined; });
	return open;
});
