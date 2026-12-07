/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { join } from 'path';
import { canManageLogin, isStartAtLoginEnabled, linuxAutostartEntry } from '../../electron-main/agentTeamLoginPolicy.js';
import { updateLoginItem } from '../../electron-main/agentTeamLogin.js';
import { FirstHideNotice } from '../../electron-main/agentTeamTrayNotice.js';

suite('agent-team: start at login', () => {
	const environment = { isBuilt: true, extensionTests: false, extensionDevelopment: false };
	test('first hide notice is delivered once across windows and restarts, pending duplicates are ignored', () => {
		let shown = false;
		let delivered: (() => void) | undefined;
		let count = 0;
		const notice = new FirstHideNotice();
		const args = [() => shown, () => { shown = true; }, (onShown: () => void) => { count++; delivered = onShown; }] as const;
		notice.show(...args);
		notice.show(...args);
		assert.strictEqual(count, 1);
		delivered!();
		notice.show(...args);
		new FirstHideNotice().show(...args);
		assert.strictEqual(count, 1);
	});
	test('a failed notice is retried without recording it as delivered', () => {
		const notice = new FirstHideNotice();
		let count = 0;
		for (let i = 0; i < 2; i++) {
			notice.show(() => false, () => assert.fail(), (_shown, failed) => { count++; failed(); });
		}
		assert.strictEqual(count, 2);
	});
	test('disabled by default and only a boolean true enables it', () => {
		assert.deepStrictEqual([undefined, false, 'true', 1, true].map(isStartAtLoginEnabled), [false, false, false, false, true]);
	});
	test('development and tests never change real login items', async () => {
		for (const blocked of [{ ...environment, isBuilt: false }, { ...environment, extensionTests: true }, { ...environment, extensionDevelopment: true }]) {
			assert.strictEqual(canManageLogin(blocked), false);
			await updateLoginItem({ environment: blocked, enabled: true, platform: 'win32', executable: 'C:\\Agent Team\\Agent Team.exe', configHome: '', name: 'agent-team' }, () => assert.fail('must not touch login items'));
		}
	});
	test('Windows registers and removes the same executable and background argument; macOS uses its native login service', async () => {
		for (const platform of ['win32', 'darwin']) {
			const calls: unknown[] = [];
			for (const enabled of [true, false]) {
				await updateLoginItem({ environment, enabled, platform, executable: 'C:\\Agent Team\\Agent Team.exe', configHome: '', name: 'agent-team' }, value => calls.push(value));
			}
			assert.deepStrictEqual(calls, platform === 'win32' ? [true, false].map(openAtLogin => ({ openAtLogin, path: 'C:\\Agent Team\\Agent Team.exe', args: ['--agent-team-background'], name: 'agent-team' })) : [{ openAtLogin: true }, { openAtLogin: false }]);
		}
	});
	test('Linux quotes Exec without a shell and escapes desktop field codes', () => {
		assert.strictEqual(linuxAutostartEntry('/opt/Agent Team/a"$`\\%bin').split('\n')[3], 'Exec="/opt/Agent Team/a\\\\"\\\\$\\\\`\\\\\\\\%%bin" --agent-team-background');
		assert.throws(() => linuxAutostartEntry('/bad\npath'));
		assert.throws(() => linuxAutostartEntry('relative'));
	});
	test('Linux writes and removes only its own XDG entry in a repo fixture', async () => {
		const configHome = await mkdtemp(join(process.cwd(), '.build/tray-login-'));
		try {
			const options = { environment, enabled: true, platform: 'linux', executable: '/opt/Agent Team/agent-team', configHome, name: 'agent-team' };
			await updateLoginItem(options, () => assert.fail('Linux must not call Electron login API'));
			const entry = join(configHome, 'autostart', 'agent-team.desktop');
			assert.strictEqual(await readFile(entry, 'utf8'), linuxAutostartEntry(options.executable));
			await updateLoginItem({ ...options, enabled: false }, () => assert.fail());
			await assert.rejects(readFile(entry), { code: 'ENOENT' });
		} finally {
			await rm(configHome, { recursive: true }); // mkdtemp above creates this owned fixture under .build
		}
	});
});
