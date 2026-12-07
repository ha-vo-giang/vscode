/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { EventEmitter } from 'events';
import sinon from 'sinon';
import { DeferredPromise } from '../../../base/common/async.js';
import { Event } from '../../../base/common/event.js';
import { upcastPartial } from '../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../base/test/common/utils.js';
import { LifecycleMainService, shouldHideInsteadOfClose } from '../../../platform/lifecycle/electron-main/lifecycleMainService.js';
import { isKeepRunningInTrayEnabled, trayIconCandidates } from '../../electron-main/agentTeamTrayPolicy.js';
import { ICodeWindow, UnloadReason } from '../../../platform/window/electron-main/window.js';
import { IEnvironmentMainService } from '../../../platform/environment/electron-main/environmentMainService.js';
import { NullLogService } from '../../../platform/log/common/log.js';
import { InMemoryTestStateMainService } from '../../../platform/test/electron-main/workbenchTestServices.js';
import { AgentTeamTray, prepareTrayIcon } from '../../electron-main/agentTeamTray.js';
import { IDisposable, toDisposable } from '../../../base/common/lifecycle.js';
import { TestConfigurationService } from '../../../platform/configuration/test/common/testConfigurationService.js';
import { IConfigurationChangeEvent } from '../../../platform/configuration/common/configuration.js';
import { ILifecycleMainService } from '../../../platform/lifecycle/electron-main/lifecycleMainService.js';
import { IWindowsMainService } from '../../../platform/windows/electron-main/windows.js';
import { IProductService } from '../../../platform/product/common/productService.js';
import type { NativeImage } from 'electron';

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

suite('agent-team: tray failure recovery', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	teardown(() => sinon.restore());
	const prototype = AgentTeamTray.prototype as unknown as { createTray(): IDisposable | undefined; reportError(message: string): void; applyLoginItem(settings: object): void; loginUpdate: Promise<void> };

	function fixture(isBuilt = false) {
		const configuration = new TestConfigurationService({ 'agentTeam.window.keepRunningInTray': true, 'agentTeam.window.startAtLogin': true });
		store.add(configuration.onDidChangeConfigurationEmitter);
		const focus = sinon.spy();
		const setKeep = sinon.spy();
		const lifecycle = upcastPartial<ILifecycleMainService>({ setKeepLastWindowInBackground: setKeep, onDidHideWindow: Event.None, isWindowInBackground: () => true });
		const windows = upcastPartial<IWindowsMainService>({ getWindows: () => [upcastPartial<ICodeWindow>({ id: 1, focus })] });
		const environment = upcastPartial<IEnvironmentMainService>({ isBuilt, args: { _: [] }, userHome: { fsPath: '/fixture-home' } as IEnvironmentMainService['userHome'] });
		const errors = sinon.stub(prototype, 'reportError');
		const tray = store.add(new AgentTeamTray(configuration, lifecycle, windows, environment, upcastPartial<IProductService>({ nameLong: 'Agent Team', applicationName: 'agent-team' }), new NullLogService(), new InMemoryTestStateMainService()));
		return { configuration, focus, setKeep, errors, tray };
	}

	test('disabling tray shows the background window before destroying its icon', async () => {
		const destroy = sinon.spy();
		sinon.stub(prototype, 'createTray').returns(toDisposable(destroy));
		const { configuration, focus, setKeep } = fixture();
		await configuration.setUserConfiguration('agentTeam.window.keepRunningInTray', false);
		configuration.onDidChangeConfigurationEmitter.fire(upcastPartial<IConfigurationChangeEvent>({ affectsConfiguration: () => true }));
		assert.strictEqual(focus.callCount, 1);
		assert.strictEqual(setKeep.lastCall.args[0], false);
		assert.ok(focus.calledBefore(destroy));
	});

	for (const missingIcon of [false, true]) {
		test(`tray creation ${missingIcon ? 'without an icon' : 'throwing'} restores the window, disables hide and reports the failure`, () => {
			const create = sinon.stub(prototype, 'createTray');
			if (missingIcon) { create.returns(undefined); } else { create.throws(new Error('tray unavailable')); }
			const { focus, setKeep, errors } = fixture();
			assert.strictEqual(focus.callCount, 1);
			assert.deepStrictEqual(setKeep.args, [[false]]);
			assert.strictEqual(errors.callCount, 1);
		});
	}

	test('macOS uses a template icon; other platforms retain the normal icon', () => {
		for (const macintosh of [false, true]) {
			const setTemplateImage = sinon.spy();
			const resized = upcastPartial<NativeImage>({ setTemplateImage });
			const resize = sinon.stub().returns(resized);
			assert.strictEqual(prepareTrayIcon(upcastPartial<NativeImage>({ resize }), macintosh), resized);
			assert.strictEqual(resize.firstCall.args[0].width, macintosh ? 18 : 32);
			assert.deepStrictEqual(setTemplateImage.args, macintosh ? [[true]] : []);
		}
	});

	test('failed login registration reports a visible error instead of accepting fake success', async () => {
		sinon.stub(prototype, 'createTray').returns(toDisposable(() => { }));
		sinon.stub(prototype, 'applyLoginItem').throws(new Error('registration denied'));
		const { tray, errors } = fixture(true);
		await (tray as unknown as typeof prototype).loginUpdate;
		assert.strictEqual(errors.callCount, 1);
		assert.match(errors.firstCall.args[0], /Could not apply Start at login/);
	});
});

suite('agent-team: tray close races', () => {
	const cleanup: (() => void)[] = [];
	// Registered before the leak check: the windows a test leaves open close (and dispose their listeners) first.
	teardown(() => { cleanup.splice(0).forEach(close => close()); sinon.restore(); });
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function fixture() {
		const service = store.add(new LifecycleMainService(new NullLogService(), new InMemoryTestStateMainService(), upcastPartial<IEnvironmentMainService>({ args: { _: [] } })));
		service.setKeepLastWindowInBackground(true);
		function window(id: number) {
			const native = new EventEmitter();
			const hide = sinon.spy();
			const close = sinon.spy();
			const code = upcastPartial<ICodeWindow>({ id, onWillLoad: Event.None, close, win: Object.assign(native, { hide, isFullScreen: () => false }) as unknown as ICodeWindow['win'] });
			service.registerWindow(code);
			let closed = false;
			const closedEvent = () => { if (!closed) { closed = true; native.emit('closed'); } };
			cleanup.push(closedEvent);
			return { code, native, hide, close, closedEvent, requestClose: () => native.emit('close', { preventDefault() { } }) };
		}
		return { service, a: window(1), b: window(2) };
	}

	for (const acknowledged of [false, true]) {
		test(`the last window hides while another CLOSE is ${acknowledged ? 'acknowledged but not closed' : 'awaiting unload'}`, async () => {
			const { service, a, b } = fixture();
			const pending = new DeferredPromise<boolean>();
			const unload = sinon.stub(service, 'unload').returns(pending.p);
			a.requestClose();
			if (acknowledged) { await pending.complete(false); }
			b.requestClose();
			assert.strictEqual(b.hide.callCount, 1);
			assert.strictEqual(unload.callCount, 1);
			assert.strictEqual(service.backgroundWindowId, b.code.id);
			if (!acknowledged) { await pending.complete(false); }
			a.closedEvent();
			assert.strictEqual(service.backgroundWindowId, b.code.id);
		});
	}

	test('a veto removes pending CLOSE; repeated close requests never unload twice', async () => {
		const { service, a, b } = fixture();
		const pending = new DeferredPromise<boolean>();
		const unload = sinon.stub(service, 'unload').onFirstCall().returns(pending.p).onSecondCall().returns(new Promise(() => { }));
		a.requestClose(); a.requestClose();
		assert.strictEqual(unload.callCount, 1);
		await pending.complete(true);
		b.requestClose();
		assert.strictEqual(b.hide.callCount, 0);
		assert.strictEqual(unload.callCount, 2);
		a.requestClose();
		assert.strictEqual(a.hide.callCount, 1);
	});

	test('pending RELOAD does not make a different window look like the last window', () => {
		const { service, a, b } = fixture();
		const unload = sinon.stub(service, 'unload').returns(new Promise(() => { }));
		void service.unload(a.code, UnloadReason.RELOAD);
		b.requestClose();
		assert.strictEqual(b.hide.callCount, 0);
		assert.strictEqual(unload.callCount, 2);
	});

	test('Quit closes every window even with pending CLOSE requests', () => {
		const { service, a, b } = fixture();
		Object.assign(service, { _quitRequested: true }); // simulate Electron before-quit without quitting the test runner
		const unload = sinon.stub(service, 'unload').returns(new Promise(() => { }));
		a.requestClose(); b.requestClose();
		assert.deepStrictEqual([unload.callCount, a.hide.callCount, b.hide.callCount], [2, 0, 0]);
	});
});
