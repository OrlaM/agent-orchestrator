import { useQuery } from "@tanstack/react-query";
import { artifactFileIcon } from "./artifact-file-icon";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isInlineArtifactUrl } from "../../shared/agent-page-url";
import { sessionArtifactFileQueryOptions } from "../hooks/useSessionWorkspaceFiles";
import { artifactContentUrl } from "../lib/artifact-content-url";
import { fileMediaKind, mediaCrossOrigin } from "../lib/file-media";
import type { ArtifactRow } from "../lib/artifacts";
import { isArtifactPlainTextPath } from "../lib/artifact-preview";
import { isMermaidPath, isRasterImagePath, isSvgPath } from "../lib/image-files";
import { isDelimitedTextPath } from "../lib/delimited-text";
import { isMarkdownPreviewPath, stripMarkdownFrontmatter } from "../lib/markdown-frontmatter";
import { MermaidBlock } from "./chat/MermaidBlock";
import { cn } from "../lib/utils";
import { MarkdownFileView } from "./markdown/MarkdownFileView";
import { PdfPreview } from "./PdfPreview";
import { TableFileView } from "./TableFileView";
import { useDownscaledImage } from "../lib/downscaled-image";
import { LOCAL_HOST } from "../lib/hosts";

const PAGE_WIDTH = 1000;
const PAGE_HEIGHT = 625;
const MARKDOWN_PAGE_WIDTH = 700;
const VISIBILITY_MARGIN_PX = 200;

function visibleContainerRect(element: HTMLElement): DOMRect | null {
	if (typeof window === "undefined") return null;
	const rect = element.getBoundingClientRect();
	if (rect.width <= 0 && rect.height <= 0) return null;
	const inView =
		rect.bottom >= -VISIBILITY_MARGIN_PX
		&& rect.top <= window.innerHeight + VISIBILITY_MARGIN_PX
		&& rect.right >= -VISIBILITY_MARGIN_PX
		&& rect.left <= window.innerWidth + VISIBILITY_MARGIN_PX;
	return inView ? rect : null;
}

function versionedUrl(url: string, version: string): string {
	return `${url}${url.includes("?") ? "&" : "?"}v=${encodeURIComponent(version)}`;
}

/** Gallery previews load near the viewport; local pages keep the isolated inline origin, Cloud and remote pages an opaque sandbox. */
export function ArtifactThumbnail({ row, previewLive = true, pageHeight = PAGE_HEIGHT, panelVisible = true }: { row: ArtifactRow; previewLive?: boolean; /** Layout height of an HTML page, for tiles taller than 16:10. */ pageHeight?: number; panelVisible?: boolean }) {
	const { t } = useTranslation();
	const container = useRef<HTMLSpanElement>(null);
	const [visible, setVisible] = useState(false);
	const [width, setWidth] = useState(0);
	const [failed, setFailed] = useState(false);
	const remote = Boolean(row.hostId && row.hostId !== LOCAL_HOST);
	const imagePath = isRasterImagePath(row.path) || isSvgPath(row.path);
	const plainText = isArtifactPlainTextPath(row.path);
	const table = isDelimitedTextPath(row.path);
	const mermaid = isMermaidPath(row.path);
	const isMarkdown = row.kind === "markdown" || isMarkdownPreviewPath(row.path);
	const textPreview = isMarkdown || plainText || table || mermaid;
	const pdfPath = /\.pdf$/i.test(row.path);
	const rawUrl = row.rawUrl;
	const contentUrl = artifactContentUrl(row.sessionId, row.path, rawUrl);
	const page = previewLive && row.kind === "html"
		? remote ? contentUrl : row.inlineUrl && isInlineArtifactUrl(row.inlineUrl) ? row.inlineUrl : undefined
		: undefined;
	const image = imagePath ? contentUrl : undefined;
	// A local photo or screenshot shows a small copy: the original is decoded once, off the main
	// thread, rather than in full by every card each time it scrolls into view. An SVG stays
	// vector, and a Cloud image is shown as it is served.
	const smallImage = useDownscaledImage(visible && image && isRasterImagePath(row.path) ? image : undefined, row.updatedAt);
	const downscaling = visible && Boolean(image) && isRasterImagePath(row.path) && smallImage === undefined;
	const imageSrc = smallImage && smallImage !== "failed" ? smallImage : image;
	// A cross-origin iframe fires load even for a 404 JSON response, so the readable artifact
	// route is checked before the page is framed, without keeping the HTML. The answer is kept
	// for this version of the file: a card scrolling back into view does not ask again. Only a
	// file that is not there is kept as unavailable; any other failure may pass, so it is an
	// error, which the next card to mount asks about again.
	const pageCheck = useQuery({
		queryKey: ["artifact-page-available", contentUrl ?? "", row.updatedAt],
		queryFn: async ({ signal }) => {
			const response = await fetch(contentUrl ?? "", { signal, cache: "no-store" });
			await response.body?.cancel();
			if (response.ok) return true;
			if (response.status === 404 || response.status === 410) return false;
			throw new Error(`artifact page check failed: ${response.status}`);
		},
		enabled: visible && Boolean(page) && Boolean(contentUrl),
		staleTime: Infinity,
		gcTime: 10 * 60_000,
		retry: false,
	});
	const pageAvailable = page && contentUrl ? (pageCheck.isError ? false : pageCheck.data) : undefined;
	// A local video shows the frame Chromium paints after a metadata preload,
	// which reads only the ranges it needs rather than the whole file.
	const localVideo = fileMediaKind(row.path) === "video";
	const video = localVideo && previewLive && panelVisible && contentUrl ? versionedUrl(contentUrl, row.updatedAt) : undefined;
	const [videoReady, setVideoReady] = useState(false);
	useLayoutEffect(() => setVideoReady(false), [video]);
	// A removed video keeps its connection unless its source is cleared; Activity reveals the same element without it.
	const videoRef = useCallback((element: HTMLVideoElement) => {
		if (video && element.getAttribute("src") !== video) element.src = video;
		return () => {
			element.removeAttribute("src");
			element.load();
		};
	}, [video]);
	const pdf = previewLive && pdfPath ? contentUrl : undefined;
	const readText = visible && Boolean(contentUrl) && textPreview;
	const fileOptions = sessionArtifactFileQueryOptions(row.sessionId, row.path, rawUrl);
	const file = useQuery({
		...fileOptions,
		queryKey: [...fileOptions.queryKey, row.updatedAt],
		enabled: readText,
		staleTime: Infinity,
		gcTime: 10 * 60_000,
		retry: false,
	});
	useEffect(() => setFailed(false), [contentUrl, pdf, video]);
	useLayoutEffect(() => {
		if (visible) return;
		const element = container.current;
		if (!element) return;
		const rect = visibleContainerRect(element);
		if (rect) {
			setVisible(true);
			return;
		}
		const observer = new IntersectionObserver(([entry]) => {
			if (!entry?.isIntersecting) return;
			setVisible(true);
			if (entry.boundingClientRect && entry.boundingClientRect.width > 0) setWidth(entry.boundingClientRect.width);
			observer.disconnect();
		}, { rootMargin: `${VISIBILITY_MARGIN_PX}px` });
		observer.observe(element);
		return () => observer.disconnect();
	}, [visible, previewLive, panelVisible]);
	useLayoutEffect(() => {
		const element = container.current;
		if (!element || (!page && !isMarkdown)) return;
		const measured = element.getBoundingClientRect().width;
		if (measured > 0) setWidth(measured);
		const observer = new ResizeObserver(([entry]) => {
			if (entry && entry.contentRect.width > 0) setWidth(entry.contentRect.width);
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [page, isMarkdown, previewLive, panelVisible]);
	const content = file.data && !file.data.binary ? file.data.content : "";
	const preview = isMarkdown ? stripMarkdownFrontmatter(content) : content;
	const text = plainText && content.trim() ? content.slice(0, 4000) : "";
	const Icon = artifactFileIcon(row);
	const unavailable = (failed || (readText && file.isError)) || pageAvailable === false || (page && !contentUrl) || (textPreview && !contentUrl)
		|| (!page && !image && !video && !pdf && !textPreview)
		|| (file.isSuccess && textPreview && !preview.trim());
	// A preview that failed to load for a reason that may pass (the network, an expired access link, a read error).
	const loadFailed = failed || (Boolean(page) && pageCheck.isError) || (readText && file.isError) || (remote && pageAvailable === false);
	// What a snapshot of this card may wait for: the preview drawn, nothing worth drawing for good, or a failure to try again later.
	const previewState = downscaling || !visible || (readText && file.isPending) || (page && pageAvailable === undefined) || (localVideo && !panelVisible) || (video && !videoReady && !failed)
		? "loading"
		: loadFailed ? "error" : unavailable ? "unavailable" : "content";
	const placeholder = (
		<span className="absolute inset-0 grid place-items-center text-passive" title={t("artifactLink.noPreview")}>
			<Icon className="size-7" />
		</span>
	);
	return (
		<span inert ref={container} data-preview-state={previewState} className={cn("pointer-events-none absolute inset-0 block overflow-hidden", isMarkdown || plainText ? "ao-document-surface" : "bg-[var(--solid-muted,var(--muted))]")} aria-hidden="true">
			{unavailable ? placeholder : !visible || downscaling ? null : image ? (
				<img src={imageSrc} alt="" decoding="sync" onError={() => setFailed(true)} className="h-full w-full object-cover object-top" />
			) : video ? (
				<>
					{videoReady ? null : <span className="absolute inset-0 grid place-items-center text-passive"><Icon className="size-icon-lg" /></span>}
					<video ref={videoRef} crossOrigin={mediaCrossOrigin(video)} muted onCanPlay={() => setVideoReady(true)} onError={() => setFailed(true)} onLoadedData={() => setVideoReady(true)} playsInline preload="metadata" src={video} tabIndex={-1} className="relative h-full w-full object-cover object-top" />
				</>
			) : page ? (
				pageAvailable ? (
					<iframe
						src={page}
						title={row.name}
						sandbox={remote ? "allow-scripts allow-forms" : "allow-scripts allow-same-origin"}
						loading="eager"
						tabIndex={-1}
						className="absolute left-0 top-0 origin-top-left border-0 bg-[var(--solid-muted,var(--muted))]"
						style={{ width: PAGE_WIDTH, height: pageHeight, transform: `scale(${width / PAGE_WIDTH})` }}
					/>
				) : null
			) : pdf ? (
				<div className="flex h-full min-h-0 flex-col overflow-hidden">
					<PdfPreview firstPageOnly onError={() => {
						setFailed(true);
						return;
					}} path={row.path} src={versionedUrl(pdf, row.updatedAt)} />
				</div>
			) : table ? (
				<TableFileView content={content.slice(0, 4000)} path={row.path} />
			) : mermaid ? (
				<div className="h-full overflow-hidden p-3"><MermaidBlock code={content} interactive={false} /></div>
			) : plainText ? (
				<pre className="m-0 h-full overflow-hidden whitespace-pre-wrap break-words p-4 font-mono text-caption leading-relaxed text-foreground [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">{text}</pre>
			) : (
				<span
					className="absolute left-0 top-0 block origin-top-left"
					style={{ width: MARKDOWN_PAGE_WIDTH, height: PAGE_HEIGHT, transform: `scale(${width / MARKDOWN_PAGE_WIDTH})` }}
				>
					<MarkdownFileView
						artifactOrigin={contentUrl ? new URL(rawUrl ?? contentUrl).origin : undefined}
						content={content}
						filePath={row.path}
						presentation="thumbnail"
						sessionId={row.sessionId}
						truncated={file.data?.contentTruncated ?? false}
						version={file.dataUpdatedAt}
					/>
				</span>
			)}
		</span>
	);
}
