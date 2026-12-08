/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// agent-team (WSO-7): the Agent Team extension opens a folder from the portal and, only when the user turned on the
// machine switch `agentTeam.fleet.remoteTrust`, trusts that folder first. Extensions have no Workspace Trust API, so
// these internal commands read and grant trust for exactly one local folder URI: never its parent, never a remote
// or non-file URI. The extension decides whether the switch allows it; this layer only refuses anything but a folder.

import { URI, UriComponents } from '../../../../base/common/uri.js';
import { Schemas } from '../../../../base/common/network.js';
import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';

export const AGENT_TEAM_TRUST_GET = '_agentTeam.workspaceTrust.get';
export const AGENT_TEAM_TRUST_SET = '_agentTeam.workspaceTrust.set';

type TrustService = Pick<IWorkspaceTrustManagementService, 'getUriTrustInfo' | 'setUrisTrust'>;

/** A local `file:` folder URI with a real path, or undefined (anything else is refused). */
export function agentTeamTrustTarget(value: unknown): URI | undefined {
	if (!value || typeof value !== 'object') {
		return undefined;
	}
	let uri: URI;
	try {
		uri = URI.revive(value as UriComponents);
	} catch {
		return undefined;
	}
	if (uri.scheme !== Schemas.file || uri.authority || !uri.path || uri.path === '/' || uri.query || uri.fragment) {
		return undefined;
	}
	return uri;
}

/** Whether that folder is trusted (by itself or a trusted parent); undefined for a refused URI. */
export async function agentTeamTrustGet(service: TrustService, value: unknown): Promise<boolean | undefined> {
	const uri = agentTeamTrustTarget(value);
	return uri ? (await service.getUriTrustInfo(uri)).trusted : undefined;
}

/** Trusts exactly that folder (adds only its own URI); false for a refused URI. */
export async function agentTeamTrustSet(service: TrustService, value: unknown): Promise<boolean> {
	const uri = agentTeamTrustTarget(value);
	if (!uri) {
		return false;
	}
	if (!(await service.getUriTrustInfo(uri)).trusted) {
		await service.setUrisTrust([uri], true);
	}
	return (await service.getUriTrustInfo(uri)).trusted;
}

CommandsRegistry.registerCommand(AGENT_TEAM_TRUST_GET, (accessor, value: unknown) => agentTeamTrustGet(accessor.get(IWorkspaceTrustManagementService), value));
CommandsRegistry.registerCommand(AGENT_TEAM_TRUST_SET, (accessor, value: unknown) => agentTeamTrustSet(accessor.get(IWorkspaceTrustManagementService), value));
