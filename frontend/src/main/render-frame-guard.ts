import { isAgentPageUrl } from "../shared/agent-page-url";

export function blocksRenderFrameNavigation(currentUrl: string, targetUrl: string, isRemoteRender: (url: string) => boolean = () => false): boolean {
	if (!isAgentPageUrl(currentUrl) && !isRemoteRender(currentUrl)) return false;
	const current = new URL(currentUrl);
	try {
		const target = new URL(targetUrl);
		return target.origin !== current.origin || target.pathname !== current.pathname || target.search !== current.search;
	} catch {
		return true;
	}
}
