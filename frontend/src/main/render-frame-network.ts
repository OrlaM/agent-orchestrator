import { isAgentPageUrl, isCloudRenderPageUrl, isOwnPageRequest } from "../shared/agent-page-url";

/** A frame as the request guard walks it: its URL, and the frame around it. */
export type GuardedFrame = { url: string; parent: GuardedFrame | null };

/**
 * The agent page a request is judged by: the nearest frame, from the
 * request's own outwards, showing a render or HTML artifact from the daemon,
 * a remote host's render, or a cloud session's render page. undefined for a
 * request of the app's own.
 */
export function nearestAgentPage(frame: GuardedFrame | null | undefined, isRemoteRender: (url: string) => boolean = () => false): string | undefined {
	for (let current = frame; current; current = current.parent) {
		if (isAgentPageUrl(current.url) || isCloudRenderPageUrl(current.url) || isRemoteRender(current.url)) return current.url;
	}
	return undefined;
}

export function shellRequestAllowed(raw: string): boolean {
	try {
		const url = new URL(raw);
		if (!["http:", "https:", "ws:", "wss:", "ftp:"].includes(url.protocol)) return true;
		return url.hostname === "127.0.0.1" || url.hostname === "[::1]" || url.hostname === "localhost" || url.hostname.endsWith(".localhost");
	} catch {
		return false;
	}
}

export async function agentPageRequestAllowed(requestUrl: string, pageUrl: string): Promise<boolean> {
	try {
		const url = new URL(requestUrl);
		if (url.protocol === "data:" || url.protocol === "blob:" || url.protocol === "about:") return true;
		return isOwnPageRequest(new URL(pageUrl), url);
	} catch {
		return false;
	}
}
