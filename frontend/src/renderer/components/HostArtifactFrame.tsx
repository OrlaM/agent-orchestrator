import { aoBridge } from "../lib/bridge";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { acquireArtifactFrame, commitArtifactFramesInside, evictArtifactFrameGroup, type ArtifactFrameOwner } from "../lib/artifact-frame-cache";
import { handleRenderClipboardWrite } from "../lib/render-frame";
import { PanelMessage, RetryButton } from "./WorkspaceDiffView";


function useFrameClipboardFallback(frame: HTMLIFrameElement | null, enabled: boolean): void {
	useEffect(() => {
		if (!frame || !enabled) return;
		const onMessage = (event: MessageEvent) => {
			if (event.source !== frame.contentWindow) return;
			const active = document.activeElement === frame && navigator.userActivation?.isActive !== false && document.hasFocus();
			handleRenderClipboardWrite(event.data, frame, active, (text) => aoBridge.clipboard.writeText(text));
		};
		window.addEventListener("message", onMessage);
		return () => window.removeEventListener("message", onMessage);
	}, [enabled, frame]);
}

function CachedHostIframe({ cacheGroup, cacheKey, owner, title, url, zoom }: {
	cacheGroup: string;
	cacheKey: string;
	owner?: ArtifactFrameOwner;
	title: string;
	url: string;
	zoom: number;
}) {
	const slotRef = useRef<HTMLDivElement>(null);
	const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
	const urlRef = useRef(url);
	urlRef.current = url;
	const titleRef = useRef(title);
	titleRef.current = title;
	const ownerRef = useRef(owner);
	ownerRef.current = owner;

	useLayoutEffect(() => {
		const slot = slotRef.current;
		if (!slot) return;
		const acquired = acquireArtifactFrame(slot, {
			key: cacheKey,
			group: cacheGroup,
			src: urlRef.current,
			title: titleRef.current,
			className: "block h-full w-full border-0 bg-white",
			sandbox: "allow-scripts allow-forms",
			allow: "clipboard-write *",
			referrerPolicy: "no-referrer",
			owner: ownerRef.current,
		});
		setFrame(acquired.frame);
		return () => {
			acquired.release();
		};
	}, [cacheGroup, cacheKey]);

	useFrameClipboardFallback(frame, true);

	useLayoutEffect(() => {
		if (!frame) return;
		frame.title = title;
		if (zoom !== 1) {
			frame.style.width = `${100 / zoom}%`;
			frame.style.height = `${100 / zoom}%`;
			frame.style.transform = `scale(${zoom})`;
			frame.style.transformOrigin = "0 0";
		} else {
			frame.style.width = "";
			frame.style.height = "";
			frame.style.transform = "";
			frame.style.transformOrigin = "";
		}
	}, [frame, title, zoom]);

	useEffect(() => {
		if (slotRef.current) commitArtifactFramesInside(slotRef.current);
	}, [frame]);
	return <div className="contents" ref={slotRef} />;
}

export function HostArtifactFrame(props: Parameters<typeof CachedHostIframe>[0]) {
	const { t } = useTranslation();
	const { url, cacheGroup } = props;
	const status = useQuery({
		queryKey: ["host-artifact-status", url],
		queryFn: async ({ signal }) => {
			const response = await fetch(url, { cache: "no-store", signal });
			await response.body?.cancel().catch(() => undefined);
			return response.status;
		},
		retry: false,
	});
	const unavailable = status.isError || (status.data !== undefined && status.data >= 400);
	useEffect(() => {
		if (unavailable) evictArtifactFrameGroup(cacheGroup);
	}, [unavailable, cacheGroup]);
	if (status.isPending) return <PanelMessage>{t("files.loading")}</PanelMessage>;
	if (status.data === 404) return <PanelMessage>{t("artifacts.unavailable")}</PanelMessage>;
	if (unavailable) {
		return <PanelMessage action={<RetryButton onClick={() => void status.refetch()} />}>{t("artifacts.accessError")}</PanelMessage>;
	}
	return <CachedHostIframe {...props} />;
}
