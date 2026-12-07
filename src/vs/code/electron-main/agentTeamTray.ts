/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Menu, nativeImage, NativeImage, Tray } from 'electron';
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

/**
 * agent-team: keeps the last window running in the background when the user closes it, with a
 * system tray icon to bring it back or to quit (like other agent desktop apps).
 */
export class AgentTeamTray extends Disposable {

	private readonly tray = this._register(new MutableDisposable());

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ILifecycleMainService private readonly lifecycleMainService: ILifecycleMainService,
		@IWindowsMainService private readonly windowsMainService: IWindowsMainService,
		@IEnvironmentMainService private readonly environmentMainService: IEnvironmentMainService,
		@IProductService private readonly productService: IProductService,
		@ILogService private readonly logService: ILogService
	) {
		super();

		this.update();
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(KEEP_RUNNING_IN_TRAY_SETTING)) {
				this.update();
			}
		}));
	}

	private update(): void {
		const enabled = !isHiddenWindowMode(this.environmentMainService) && isKeepRunningInTrayEnabled(this.configurationService.getValue(KEEP_RUNNING_IN_TRAY_SETTING), {
			extensionTests: !!this.environmentMainService.extensionTestsLocationURI,
			extensionDevelopment: !!this.environmentMainService.extensionDevelopmentLocationURI
		});
		this.lifecycleMainService.setKeepLastWindowInBackground(enabled);
		if (!enabled) {
			this.tray.clear();
		} else if (!this.tray.value) {
			this.tray.value = this.createTray();
		}
	}

	private createTray(): IDisposable | undefined {
		const icon = this.icon();
		if (!icon) {
			this.logService.warn('AgentTeamTray: no tray icon found; the window still stays in the background');
			return undefined;
		}

		const tray = new Tray(icon);
		const name = this.productService.nameLong;
		tray.setToolTip(name);
		tray.setContextMenu(Menu.buildFromTemplate([
			{ label: localize('agentTeamTray.open', "Open {0}", name), click: () => this.open() },
			{ type: 'separator' },
			{ label: localize('agentTeamTray.quit', "Quit {0}", name), click: () => this.lifecycleMainService.quit() }
		]));
		if (!isMacintosh) {
			tray.on('click', () => this.open());
		}

		return toDisposable(() => tray.destroy());
	}

	private icon(): NativeImage | undefined {
		for (const candidate of trayIconCandidates(this.environmentMainService.appRoot)) {
			const image = nativeImage.createFromPath(candidate);
			if (!image.isEmpty()) {
				return image.resize({ width: isMacintosh ? 18 : 32, height: isMacintosh ? 18 : 32, quality: 'best' });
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
