/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const START_AT_LOGIN_SETTING = 'agentTeam.window.startAtLogin';
export const BACKGROUND_ARGUMENT = '--agent-team-background';

export function canManageLogin(environment: { isBuilt: boolean; extensionTests: boolean; extensionDevelopment: boolean }): boolean {
	return environment.isBuilt && !environment.extensionTests && !environment.extensionDevelopment;
}

export function isStartAtLoginEnabled(value: unknown): boolean {
	return value === true;
}

/** Escape both the desktop entry string and the Exec argument; percent introduces field codes. */
export function linuxAutostartEntry(executable: string): string {
	if (/[\r\n\0]/.test(executable) || !executable.startsWith('/')) {
		throw new Error('Autostart requires an absolute executable path without control characters');
	}
	const argument = executable.replace(/[\\"`$]/g, '\\$&').replace(/%/g, '%%').replace(/\\/g, '\\\\');
	return `[Desktop Entry]\nType=Application\nName=Agent Team\nExec="${argument}" ${BACKGROUND_ARGUMENT}\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`;
}
