/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from '../../base/common/path.js';
import { isWindows } from '../../base/common/platform.js';

/**
 * agent-team: the setting (contributed by the Agent Team extension, application scope) that keeps
 * the last window running in the system tray when the user closes it.
 */
export const KEEP_RUNNING_IN_TRAY_SETTING = 'agentTeam.window.keepRunningInTray';

/**
 * agent-team: whether the app keeps running in the tray. On unless the user turned the setting off;
 * never while extension tests or an extension development host run (their close must end the app).
 */
export function isKeepRunningInTrayEnabled(value: unknown, environment: { extensionTests: boolean; extensionDevelopment: boolean }): boolean {
	return value !== false && !environment.extensionTests && !environment.extensionDevelopment;
}

/**
 * agent-team: the tray icon candidates, relative to the application root, for this platform.
 * `resources/linux/code.png` is packaged for Linux and macOS (`build/gulpfile.vscode.ts`).
 */
export function trayIconCandidates(appRoot: string): string[] {
	if (isWindows) {
		return [join(appRoot, 'resources', 'win32', 'code_70x70.png'), join(appRoot, 'resources', 'win32', 'code_150x150.png')];
	}
	return [join(appRoot, 'resources', 'linux', 'code.png')];
}
