/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Default import, read at call time: the unit test runner loads this file in a renderer, whose electron module has no main-process APIs.
import electron from 'electron';
import type { NativeImage } from 'electron';
import { isAbsolute, join } from 'path';
import { isMacintosh } from '../../base/common/platform.js';
import { Disposable, IDisposable, MutableDisposable, toDisposable } from '../../base/common/lifecycle.js';
import { localize } from '../../nls.js';
import { IConfigurationService } from '../../platform/configuration/common/configuration.js';
import { IEnvironmentMainService } from '../../platform/environment/electron-main/environmentMainService.js';
import { ILifecycleMainService } from '../../platform/lifecycle/electron-main/lifecycleMainService.js';
import { ILogService } from '../../platform/log/common/log.js';
import { IProductService } from '../../platform/product/common/productService.js';
import { FocusMode } from '../../platform/native/common/native.js';
import { isHiddenWindowMode, IWindowsMainService, OpenContext } from '../../platform/windows/electron-main/windows.js';
import { isKeepRunningInTrayEnabled, KEEP_RUNNING_IN_TRAY_SETTING, trayIconCandidates } from './agentTeamTrayPolicy.js';
import { IStateService } from '../../platform/state/node/state.js';
import { canManageLogin, isStartAtLoginEnabled, START_AT_LOGIN_SETTING } from './agentTeamLoginPolicy.js';
import { updateLoginItem } from './agentTeamLogin.js';
import { FirstHideNotice } from './agentTeamTrayNotice.js';

export function prepareTrayIcon(image: NativeImage, macintosh = isMacintosh): NativeImage {
	const resized = image.resize({ width: macintosh ? 18 : 32, height: macintosh ? 18 : 32, quality: 'best' });
	if (macintosh) {
		resized.setTemplateImage(true);
	}
	return resized;
}

/**
 * agent-team: keeps the last window running in the background when the user closes it, with a
 * system tray icon to bring it back or to quit (like other agent desktop apps).
 */
export class AgentTeamTray extends Disposable {

	private readonly tray = this._register(new MutableDisposable());
	private loginUpdate: Promise<void> = Promise.resolve();
	private readonly notice = this._register(new MutableDisposable());
	private readonly firstHideNotice = new FirstHideNotice();

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ILifecycleMainService private readonly lifecycleMainService: ILifecycleMainService,
		@IWindowsMainService private readonly windowsMainService: IWindowsMainService,
		@IEnvironmentMainService private readonly environmentMainService: IEnvironmentMainService,
		@IProductService private readonly productService: IProductService,
		@ILogService private readonly logService: ILogService,
		@IStateService private readonly stateService: IStateService
	) {
		super();

		this.update();
		this.updateLogin();
		this._register(this.lifecycleMainService.onDidHideWindow(() => this.showFirstHideNotice()));
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(KEEP_RUNNING_IN_TRAY_SETTING)) {
				this.update();
			}
			if (e.affectsConfiguration(START_AT_LOGIN_SETTING)) {
				this.updateLogin();
			}
		}));
	}

	private updateLogin(): void {
		const environment = {
			isBuilt: this.environmentMainService.isBuilt,
			extensionTests: !!this.environmentMainService.extensionTestsLocationURI,
			extensionDevelopment: !!this.environmentMainService.extensionDevelopmentLocationURI
		};
		if (!canManageLogin(environment)) {
			return;
		}
		const enabled = isStartAtLoginEnabled(this.configurationService.getValue(START_AT_LOGIN_SETTING));
		const xdgHome = process.env['XDG_CONFIG_HOME'];
		// Serialize rapid toggles so the final preference always wins on Linux too.
		this.loginUpdate = this.loginUpdate.then(() => updateLoginItem({
			environment,
			enabled,
			platform: process.platform,
			executable: process.execPath,
			configHome: xdgHome && isAbsolute(xdgHome) ? xdgHome : join(this.environmentMainService.userHome.fsPath, '.config'),
			name: this.productService.applicationName
		}, settings => this.applyLoginItem(settings))).catch(error => {
			this.logService.error('AgentTeamTray: cannot update start at login', error);
			this.reportError(localize('agentTeamTray.loginError', "Could not apply Start at login. Check your operating system's login settings and try again."));
		});
	}

	/** Registers the login item and checks the system took it (macOS may need approval in System Settings). */
	protected applyLoginItem(settings: { openAtLogin: boolean; path?: string; args?: string[]; name?: string }): void {
		electron.app.setLoginItemSettings(settings);
		const actual = electron.app.getLoginItemSettings(isMacintosh ? undefined : { path: settings.path, args: settings.args });
		if (actual.openAtLogin !== settings.openAtLogin || (isMacintosh && settings.openAtLogin && actual.status === 'requires-approval')) {
			throw new Error('Login registration was not applied or requires approval in system settings');
		}
	}

	private reportError(message: string): void {
		void electron.dialog.showMessageBox({ type: 'error', title: this.productService.nameLong, message }).catch(error => this.logService.error(error));
	}

	private showFirstHideNotice(): void {
		const key = 'agentTeam.tray.firstHideNoticeShown';
		if (!electron.Notification.isSupported()) {
			return;
		}
		this.firstHideNotice.show(() => this.stateService.getItem<boolean>(key, false), () => this.stateService.setItem(key, true), (shown, failed) => {
			const name = this.productService.nameLong;
			const notification = new electron.Notification({
				title: localize('agentTeamTray.noticeTitle', "{0} keeps running in the tray", name),
				body: localize('agentTeamTray.noticeBody', "Your agents and portal connection keep running. Use Open {0} in the tray menu to return, or Quit {0} to exit.", name)
			});
			notification.on('click', () => { void this.open(); });
			notification.once('show', shown);
			notification.once('failed', failed);
			this.notice.value = toDisposable(() => notification.close());
			notification.show();
		});
	}

	private update(): void {
		const enabled = !isHiddenWindowMode(this.environmentMainService) && isKeepRunningInTrayEnabled(this.configurationService.getValue(KEEP_RUNNING_IN_TRAY_SETTING), {
			extensionTests: !!this.environmentMainService.extensionTestsLocationURI,
			extensionDevelopment: !!this.environmentMainService.extensionDevelopmentLocationURI
		});
		if (!enabled) {
			this.lifecycleMainService.setKeepLastWindowInBackground(false);
			this.revealBackgroundWindows();
			this.tray.clear();
			return;
		}
		try {
			if (!this.tray.value) {
				this.tray.value = this.createTray();
			}
			if (!this.tray.value) {
				throw new Error('No usable tray icon');
			}
			this.lifecycleMainService.setKeepLastWindowInBackground(true);
		} catch (error) {
			this.lifecycleMainService.setKeepLastWindowInBackground(false);
			this.revealBackgroundWindows();
			this.logService.error('AgentTeamTray: cannot create tray', error);
			this.reportError(localize('agentTeamTray.createError', "Could not create the system tray icon. Agent Team will keep its window visible and close normally."));
		}
	}

	private revealBackgroundWindows(): void {
		for (const window of this.windowsMainService.getWindows()) {
			if (this.lifecycleMainService.isWindowInBackground(window.id)) {
				window.focus({ mode: FocusMode.Force });
			}
		}
	}

	private createTray(): IDisposable | undefined {
		const icon = this.icon();
		if (!icon) {
			return undefined;
		}

		const tray = new electron.Tray(icon);
		try {
			const name = this.productService.nameLong;
			tray.setToolTip(name);
			tray.setContextMenu(electron.Menu.buildFromTemplate([
				{ label: localize('agentTeamTray.open', "Open {0}", name), click: () => this.open() },
				{ type: 'separator' },
				{ label: localize('agentTeamTray.quit', "Quit {0}", name), click: () => this.lifecycleMainService.quit() }
			]));
			if (!isMacintosh) {
				tray.on('click', () => this.open());
			}
		} catch (error) {
			tray.destroy();
			throw error;
		}

		return toDisposable(() => tray.destroy());
	}

	private icon(): NativeImage | undefined {
		for (const candidate of trayIconCandidates(this.environmentMainService.appRoot)) {
			const image = electron.nativeImage.createFromPath(candidate);
			if (!image.isEmpty()) {
				return prepareTrayIcon(image);
			}
		}

		return undefined;
	}

	/**
	 * Show the window kept in the background, else the last active window, else a new empty one.
	 */
	async open(): Promise<void> {
		const backgroundId = this.lifecycleMainService.backgroundWindowId;
		const window = (backgroundId !== undefined ? this.windowsMainService.getWindowById(backgroundId) : undefined) ?? this.windowsMainService.getLastActiveWindow();
		if (window) {
			window.focus({ mode: FocusMode.Force });
			return;
		}

		await this.windowsMainService.openEmptyWindow({ context: OpenContext.MENU });
	}
}
