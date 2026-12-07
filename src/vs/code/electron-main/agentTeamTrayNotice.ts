/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Persist only a delivered notification; failed/unsupported notifications can retry next hide. */
export class FirstHideNotice {
	private pending = false;

	show(hasShown: () => boolean, markShown: () => void, notify: (shown: () => void, failed: () => void) => void): void {
		if (this.pending || hasShown()) {
			return;
		}
		this.pending = true;
		try {
			notify(() => { markShown(); this.pending = false; }, () => { this.pending = false; });
		} catch (error) {
			this.pending = false;
			throw error;
		}
	}
}
