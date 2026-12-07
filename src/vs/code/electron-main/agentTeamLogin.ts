/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir, writeFile, unlink } from 'fs/promises';
import { isAbsolute, join } from 'path';
import { canManageLogin, linuxAutostartEntry } from './agentTeamLoginPolicy.js';

export async function updateLoginItem(options: {
	environment: Parameters<typeof canManageLogin>[0];
	enabled: boolean;
	platform: string;
	executable: string;
	configHome: string;
	name: string;
}, setLoginItem: (settings: { openAtLogin: boolean; path?: string; args?: string[]; name?: string }) => void): Promise<void> {
	if (!canManageLogin(options.environment)) {
		return;
	}
	if (options.platform === 'win32') {
		// Electron quotes the executable path; arguments contain no paths or shell syntax.
		setLoginItem({ openAtLogin: options.enabled, path: options.executable, args: ['--agent-team-background'], name: options.name });
	} else if (options.platform === 'darwin') {
		// macOS ignores args/path. wasOpenedAtLogin supplies the startup intent instead.
		setLoginItem({ openAtLogin: options.enabled });
	} else if (options.platform === 'linux') {
		if (!isAbsolute(options.configHome) || !/^[a-zA-Z0-9._-]+$/.test(options.name)) {
			throw new Error('Invalid autostart location');
		}
		const directory = join(options.configHome, 'autostart');
		const entry = join(directory, `${options.name}.desktop`);
		if (options.enabled) {
			const content = linuxAutostartEntry(options.executable);
			await mkdir(directory, { recursive: true });
			await writeFile(entry, content, { mode: 0o600 });
		} else {
			try {
				await unlink(entry);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
					throw error;
				}
			}
		}
	}
}
