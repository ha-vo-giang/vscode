/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { timeout } from '../../../../base/common/async.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { runWithFakedTimers } from '../../../../base/test/common/timeTravelScheduler.js';
import { createProgressThrottle } from '../../common/updateProgress.js';

suite('UpdateProgress', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('a steady stream of chunks reports progress every interval instead of only when it stalls', () => runWithFakedTimers({}, async () => {
		const reports: number[] = [];
		let bytes = 0;
		const throttle = createProgressThrottle(() => reports.push(bytes), 500);
		// 3 s of chunks every 100 ms, then a stall.
		for (let i = 0; i < 30; i++) {
			bytes += 10;
			throttle.trigger();
			await timeout(100);
		}
		await timeout(1000);
		throttle.dispose();
		assert.deepStrictEqual(reports, [50, 100, 150, 200, 250, 300]);
	}));

	test('dispose drops a pending report', () => runWithFakedTimers({}, async () => {
		const reports: number[] = [];
		const throttle = createProgressThrottle(() => reports.push(1), 500);
		throttle.trigger();
		throttle.dispose();
		await timeout(1000);
		assert.deepStrictEqual(reports, []);
	}));
});
