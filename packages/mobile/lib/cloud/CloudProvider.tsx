export type Account = { id: string; email: string; name?: string; avatarUrl?: string };
import type { CloudClient } from "./client";
import type { SharedCloudProject, SharedSessionAccess } from "./shared";
import type { CloudMe, CloudOrganization, CloudProject, CloudProviderConnection, CloudSession } from "./types";

export type CloudStatus = "loading" | "signed-out" | "connecting" | "ready" | "error";

export type CloudScopedWrites = {
	upsertSession(session: CloudSession): void;
	upsertProject(project: CloudProject): void;
};

export type CloudState = {
	status: CloudStatus;
	account: Account | null;
	me: CloudMe | null;
	org: CloudOrganization | null;
	error: string | null;
	client: CloudClient;
	projects: CloudProject[];
	projectsLoaded: boolean;
	projectsError: string | null;
	sessions: CloudSession[];
	sessionsLoaded: boolean;
	sessionsError: string | null;
	connections: CloudProviderConnection[];
	connectionsLoaded: boolean;
	notificationsUnread: number;
	shared: SharedCloudProject[];
	sharedLoaded: boolean;
	sharedError: string | null;
	sharedAccess: Record<string, SharedSessionAccess>;
	chatHarnesses: readonly string[];
	signIn(options?: { resume?: boolean }): Promise<Account | null>;
	signOut(options?: { keepPush?: boolean }): Promise<void>;
	refresh(): Promise<void>;
	refreshProjects(): Promise<void>;
	refreshSessions(): Promise<void>;
	refreshConnections(): Promise<void>;
	refreshNotifications(): Promise<void>;
	refreshShared(): Promise<void>;
	upsertSession(session: CloudSession): void;
	upsertProject(project: CloudProject): void;
	scoped(): CloudScopedWrites;
	watch(): () => void;
};

const refresh = async () => {};
const writes: CloudScopedWrites = { upsertProject() {}, upsertSession() {} };
const local: CloudState = {
	status: "signed-out", account: null, me: null, org: null, error: null,
	client: new Proxy({} as CloudClient, {
		get: (_, key) => key === "then" ? undefined : async () => { throw new Error("Hosted services are unavailable."); },
	}),
	projects: [], projectsLoaded: true, projectsError: null,
	sessions: [], sessionsLoaded: true, sessionsError: null,
	connections: [], connectionsLoaded: true, notificationsUnread: 0,
	shared: [], sharedLoaded: true, sharedError: null, sharedAccess: {}, chatHarnesses: [],
	signIn: async () => null, signOut: refresh, refresh, refreshProjects: refresh, refreshSessions: refresh,
	refreshConnections: refresh, refreshNotifications: refresh, refreshShared: refresh,
	...writes, scoped: () => writes, watch: () => () => {},
};

export function useCloud(): CloudState {
	return local;
}
