/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../base/test/common/utils.js';
import { shouldHideInsteadOfClose } from '../../../platform/lifecycle/electron-main/lifecycleMainService.js';
import { isKeepRunningInTrayEnabled, trayIconCandidates } from '../../electron-main/agentTeamTrayPolicy.js';

suite('agent-team: keep running in the tray', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('only the last window hides, at most one stays in the background, never once quit was requested', () => {
		const base = { keep: true, quitRequested: false, windows: 1, background: 0 };
		assert.deepStrictEqual({
			lastWindow: shouldHideInsteadOfClose(base),
			settingOff: shouldHideInsteadOfClose({ ...base, keep: false }),
			quitRequested: shouldHideInsteadOfClose({ ...base, quitRequested: true }),
			otherWindowsOpen: shouldHideInsteadOfClose({ ...base, windows: 2 }),
			anotherWindowInBackground: shouldHideInsteadOfClose({ ...base, windows: 2, background: 1 }),
		}, {
			lastWindow: true,
			settingOff: false,
			quitRequested: false,
			otherWindowsOpen: false,
			anotherWindowInBackground: false,
		});
	});

	test('on unless turned off, never for extension tests or development', () => {
		const normal = { extensionTests: false, extensionDevelopment: false };
		assert.deepStrictEqual([
			isKeepRunningInTrayEnabled(undefined, normal),
			isKeepRunningInTrayEnabled(true, normal),
			isKeepRunningInTrayEnabled(false, normal),
			isKeepRunningInTrayEnabled(true, { ...normal, extensionTests: true }),
			isKeepRunningInTrayEnabled(true, { ...normal, extensionDevelopment: true }),
		], [true, true, false, false, false]);
	});

	test('the tray icon comes from a packaged resource', () => {
		const candidates = trayIconCandidates('/app');
		assert.ok(candidates.length > 0 && candidates.every(candidate => /[\\/]resources[\\/](win32|linux)[\\/]code[^\\/]*\.png$/.test(candidate)), candidates.join(', '));
	});
});
