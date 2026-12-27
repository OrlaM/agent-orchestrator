import { AoError } from "../../../../packages/shared/telemetry/ao-error";
import { aoBridge } from "./bridge";
import { disconnectHost } from "./host-clients";
import { requestRemoteHostsRefresh } from "../hooks/useRemoteHosts";

type RemovableHost = { hostId: string; url: string };

const NOT_SAVED = "Host does not belong to this account.";

async function savedUrl(hostId: string): Promise<string | undefined> {
	const saved = await aoBridge.remotes.list();
	if (!Array.isArray(saved)) throw new AoError("REMOTE_HOST_LIST_FAILED", saved.message);
	return saved.find((entry) => entry.hostId === hostId)?.url;
}

export async function removeRemoteHost(host: RemovableHost): Promise<void> {
	try {
		await aoBridge.remotes.remove(host.url);
	} catch (error) {
		if (!(error instanceof Error && error.message.includes(NOT_SAVED))) throw error;
		const moved = host.hostId ? await savedUrl(host.hostId) : undefined;
		if (moved === host.url) throw error;
		if (moved !== undefined) await aoBridge.remotes.remove(moved);
	}
	if (host.hostId) await disconnectHost(host.hostId);
	requestRemoteHostsRefresh();
}
