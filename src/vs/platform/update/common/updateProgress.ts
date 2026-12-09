/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '../../../base/common/lifecycle.js';

export interface IProgressThrottle extends IDisposable {
	trigger(): void;
}

/**
 * Reports at most once per `interval` while `trigger` keeps being called.
 * A Delayer would debounce instead: it restarts its timer on every downloaded chunk,
 * so a steady download never reports progress until it stalls.
 */
export function createProgressThrottle(report: () => void, interval: number): IProgressThrottle {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return {
		trigger() {
			if (timer === undefined) {
				timer = setTimeout(() => { timer = undefined; report(); }, interval);
			}
		},
		dispose() {
			if (timer !== undefined) {
				clearTimeout(timer);
				timer = undefined;
			}
		}
	};
}
