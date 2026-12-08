/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IWorkspaceTrustUriInfo } from '../../../../../platform/workspace/common/workspaceTrust.js';
import { agentTeamTrustGet, agentTeamTrustSet, agentTeamTrustTarget } from '../../common/agentTeamWorkspaceTrust.js';

class FakeTrust {
	readonly trusted = new Set<string>();
	readonly set: string[][] = [];
	async getUriTrustInfo(uri: URI): Promise<IWorkspaceTrustUriInfo> {
		// A trusted parent trusts its children, as the real service does.
		const trusted = [...this.trusted].some(t => uri.path === t || uri.path.startsWith(t + '/'));
		return { uri, trusted };
	}
	async setUrisTrust(uris: URI[], trusted: boolean): Promise<void> {
		this.set.push(uris.map(u => u.path));
		for (const u of uris) {
			if (trusted) {
				this.trusted.add(u.path);
			} else {
				this.trusted.delete(u.path);
			}
		}
	}
}

suite('agent-team workspace trust commands (WSO-7)', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('only a local file folder URI is accepted', () => {
		assert.ok(agentTeamTrustTarget(URI.file('/home/u/repo').toJSON()));
		for (const bad of [undefined, null, 'file:///home/u/repo', 42, URI.parse('vscode-remote://ssh/home/u').toJSON(), URI.parse('file://server/share/repo').toJSON(),
			URI.parse('file:///').toJSON(), URI.parse('file:///home/u/repo?x=1').toJSON(), URI.parse('untitled:Untitled-1').toJSON()]) {
			assert.strictEqual(agentTeamTrustTarget(bad), undefined, JSON.stringify(bad));
		}
	});

	test('set trusts exactly that folder, never its parent; get reads it back', async () => {
		const service = new FakeTrust();
		const repo = URI.file('/home/u/projects/app').toJSON();
		assert.strictEqual(await agentTeamTrustGet(service, repo), false);
		assert.strictEqual(await agentTeamTrustSet(service, repo), true);
		assert.deepStrictEqual(service.set, [['/home/u/projects/app']]);
		assert.strictEqual(await agentTeamTrustGet(service, URI.file('/home/u/projects').toJSON()), false, 'the parent stays untrusted');
		assert.strictEqual(await agentTeamTrustSet(service, repo), true);
		assert.strictEqual(service.set.length, 1, 'an already trusted folder is not written again');
	});

	test('a refused URI never reaches the service', async () => {
		const service = new FakeTrust();
		assert.strictEqual(await agentTeamTrustSet(service, URI.parse('file://server/share').toJSON()), false);
		assert.strictEqual(await agentTeamTrustGet(service, 'C:\\repo'), undefined);
		assert.deepStrictEqual(service.set, []);
	});
});
