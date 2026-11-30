/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { isUpdateOlderThanBuild } from '../../common/update.js';

suite('isUpdateOlderThanBuild', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const buildDate = '2026-11-30T15:59:10+07:00';
	const built = Date.parse(buildDate);

	test('blocks an update published before this build (unpublished local build)', () => {
		assert.strictEqual(isUpdateOlderThanBuild({ version: 'a', timestamp: built - 1 }, buildDate), true);
	});

	test('allows an update published after this build', () => {
		assert.strictEqual(isUpdateOlderThanBuild({ version: 'a', timestamp: built + 1 }, buildDate), false);
	});

	test('allows the update when either time is unknown', () => {
		assert.strictEqual(isUpdateOlderThanBuild({ version: 'a' }, buildDate), false);
		assert.strictEqual(isUpdateOlderThanBuild({ version: 'a', timestamp: built - 1 }, undefined), false);
		assert.strictEqual(isUpdateOlderThanBuild({ version: 'a', timestamp: built - 1 }, 'not a date'), false);
	});
});
