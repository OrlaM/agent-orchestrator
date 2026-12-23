const ARCHIVE_ON_MERGE_CHANGE_SOURCES = ["notice_modal", "settings"] as const;
export type ArchiveOnMergeChangeSource = (typeof ARCHIVE_ON_MERGE_CHANGE_SOURCES)[number];
export type ReleaseChannel = "stable" | "nightly" | "rc" | "feature" | "unknown";

export function releaseChannelFrom(settings: { channel?: unknown; feature?: unknown } | null | undefined): ReleaseChannel {
	if (!settings) return "unknown";
	if (settings.feature != null) return "feature";
	if (settings.channel === "nightly") return "nightly";
	if (settings.channel === "rc") return "rc";
	if (settings.channel === "latest") return "stable";
	return "unknown";
}
export function routeSurface(pathname: string): string {
	if (pathname === "/") return "home";
	if (/^\/settings(?:\/|$)/.test(pathname)) return "global_settings";
	if (/^\/projects\/[^/]+\/sessions\/[^/]+$/.test(pathname)) return "session_detail";
	if (/^\/projects\/[^/]+(?:\/|$)/.test(pathname)) {
		if (/\/settings$/.test(pathname)) return "project_settings";
		return "project_board";
	}
	if (/^\/sessions\/[^/]+$/.test(pathname)) return "session_detail";
	if (/^\/automations(?:\/|$)/.test(pathname)) return "automations";
	if (/^\/artifacts(?:\/|$)/.test(pathname)) return "artifacts";
	return "other";
}
export function automationPromptLengthBucket(prompt: string): string {
	const length = new TextEncoder().encode(prompt).length;
	if (length <= 80) return "xs";
	if (length <= 240) return "s";
	if (length <= 800) return "m";
	if (length <= 2000) return "l";
	return "xl";
}

export function isAnalyticsOptedOut() { return true; }
export function isDeniedEvent(_event: string) { return true; }
export function telemetryStorage(): Storage | undefined { return undefined; }
export function withTelemetryContext(properties: Record<string, unknown>) { return properties; }
export async function captureRendererEvent(_event: string, _properties?: Record<string, unknown>) { return false; }
export function captureRendererEventOnUnload(_event: string, _properties?: Record<string, unknown>) { return false; }
export async function captureRendererException(_error: unknown, _properties?: Record<string, unknown>, _event?: ErrorEvent) {}
export async function addRendererExceptionStep(_message: string, _properties?: Record<string, unknown>) {}
export function bindRendererErrorHandlers() {}
export async function exitFeedbackAllowed() { return false; }
export async function hashedTelemetryID(_value: unknown): Promise<string | undefined> { return undefined; }
export function setReleaseChannelContext(_channel: ReleaseChannel) {}
export function setCloudTelemetryContext(_context: unknown) {}
export function setProjectClickOpensOrchestratorSnapshot(_value: boolean) {}
export function clearCheckUpdateFailures(_storage: Storage) {}
export function clearCloudUser() {}
export async function identifyCloudUser(_user: unknown) {}
export function noteCloudSignInWebVisitor(_user: unknown, _visitor: unknown) {}
