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
