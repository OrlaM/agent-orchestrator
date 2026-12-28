import { recordArtifactOpened } from "../lib/opened-artifacts";
import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ChevronLeft, Code2, Eye, FolderOpen, Maximize2, Minimize2, SquareTerminal, ZoomIn, ZoomOut } from "@/components/app-icons";
import { isInlineArtifactUrl } from "../../shared/agent-page-url";
import type { OpenArtifactsTargetId } from "../../shared/editor-handoff";
import { useOpenSessionArtifacts } from "../hooks/useEditorHandoff";
import { useHostServesMediaVersions, useRestoreArtifactVersion } from "../hooks/useArtifactVersions";
import { useArtifactFileChanges } from "../hooks/useArtifactFileChanges";
import { sessionArtifactFileQueryOptions, type ArtifactSave } from "../hooks/useSessionWorkspaceFiles";
import type { ArtifactMenuAction, ArtifactMenuActions } from "../lib/artifact-menu";
import { commitArtifactFramesInside, moveElement, parkArtifactFramesInside } from "../lib/artifact-frame-cache";
import { ArtifactScrollMemory, ArtifactScrollMemoryContext, useArtifactScrollRestore } from "../lib/artifact-scroll-memory";
import { ArtifactZoomContext, ArtifactZoomController, MAX_ARTIFACT_ZOOM, MIN_ARTIFACT_ZOOM, ZOOM_CONTROLS_REVEAL_PX, applyZoomShortcut, useArtifactZoomState, useArtifactZoomTarget, wheelZoomFactor, zoomShortcut } from "../lib/artifact-zoom";
import { useArtifactFrameEscape } from "../lib/artifact-escape";
import { aoBridge } from "../lib/bridge";
import { fileMediaKind } from "../lib/file-media";
import { isMacPlatform, isWindowsPlatform } from "../lib/platform";
import { artifactKey, type ArtifactRow } from "../lib/artifacts";
import { isArchivedSession } from "../lib/standalone-archive";
import { LOCAL_HOST, sessionUiKey } from "../lib/hosts";
import { useHasChatSurface } from "../lib/chat-context-bus";
import { cn } from "../lib/utils";
import { useUiStore, type RememberedArtifactsView, type ScrollPosition } from "../stores/ui-store";
import type { SessionArtifact, WorkspaceSession } from "../types/workspace";
import { AppBrowserLinkContext } from "./AppLink";
import { ArtifactActionsMenu } from "./ArtifactActionsMenu";
import { artifactAtPath, deliverableArtifacts } from "../../../../packages/shared/artifacts/deliverables";
import { artifactCommentsKind, localCommentsPickable } from "./artifact-comments/ArtifactComments";
import { LocalArtifactCommentsButton } from "./artifact-comments/LocalArtifactComments";
import { ArtifactChatDock, DAEMON_SEND_MAX_BYTES, daemonSessionSender } from "./artifact-comments/ArtifactChatDock";
import { closeOneNoteLayer } from "./artifact-comments/ArtifactNoteBox";
import { ArtifactOverlayContext, overlayInside } from "./artifact-comments/artifact-overlay";
import { ArtifactBarContext, useArtifactBar } from "./artifact-comments/artifact-bar";
import type { ArtifactIdentity } from "../hooks/useArtifactCommentQueue";
import { ArtifactPageFeedback } from "./ArtifactPageFeedback";
import { artifactCommentsKey, useArtifactCommentsStore } from "../stores/artifact-comments-store";
import { ArtifactGalleryCard } from "./ArtifactGalleryCard";
import { ArtifactFindScope } from "./ArtifactFindScope";
import { ArtifactFileView } from "./ArtifactFileView";
import { ArtifactHistoryMenu, ArtifactVersionPreview } from "./ArtifactHistory";
import { HostArtifactFrame } from "./HostArtifactFrame";
import { ArtifactPageFrame } from "./ArtifactPageFrame";
import { Button } from "./ui/button";
import { DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator } from "./ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { BrowserIcon } from "./icons";
import { PanelMessage } from "./WorkspaceDiffView";
import { GridSpacer, useVirtualGridRows } from "../hooks/useVirtualGridRows";
import { artifactRenameContext, listArtifactPaths, type ListedArtifactPaths } from "../lib/artifact-note-paths";

export type ArtifactOpenRequest = { feedback?: boolean; key: number; path: string };

// How long a failed open or copy stays in the header.
const ERROR_CLEAR_MS = 5_000;

/** The session's artifacts, newest first. */
function sortedArtifacts(artifacts: SessionArtifact[]): SessionArtifact[] {
	return [...artifacts].sort(
		(a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || a.path.localeCompare(b.path),
	);
}

/** What the view shows when it mounts. */
type InitialArtifactsView = {
	path: string | null;
	awaited: boolean;
	htmlSource: boolean;
	previewVersion: number | null;
	zoom?: number;
	scroll?: ScrollPosition;
	requestKey?: number;
	/** The file was kept unlisted because the list was still loading: it shows once listed, or goes when the list settles without it. */
	untilListed?: boolean;
};

/**
 * The view as the session last left it, so the tab and the session come back
 * as they were: the same file, page or source, version, zoom and scroll. An
 * open request made while the view was away (a Summary or chat link) wins. A
 * file renamed meanwhile is found by the path it had; one deleted meanwhile
 * leaves the list showing, unless the list is still loading.
 */
export function initialArtifactsView(
	memory: RememberedArtifactsView | undefined,
	request: ArtifactOpenRequest | null | undefined,
	files: readonly SessionArtifact[] | undefined,
	listPending: boolean,
): InitialArtifactsView {
	if (request && request.key !== memory?.requestKey) {
		return { path: request.path, awaited: true, htmlSource: false, previewVersion: null, requestKey: request.key };
	}
	const list: InitialArtifactsView = { path: null, awaited: false, htmlSource: false, previewVersion: null, requestKey: memory?.requestKey };
	if (!memory) return list;
	if (memory.path === null) return { ...list, scroll: memory.scroll };
	const listed = artifactAtPath(files, memory.path);
	if (!listed && !memory.awaited && !listPending) return list;
	const renamed = listed !== undefined && listed.path !== memory.path;
	return {
		path: listed?.path ?? memory.path,
		awaited: Boolean(memory.awaited) && !listed,
		htmlSource: Boolean(memory.htmlSource),
		// A saved version belongs to the path it was saved under.
		previewVersion: renamed ? null : memory.previewVersion ?? null,
		zoom: memory.zoom,
		scroll: memory.scroll,
		requestKey: memory.requestKey,
		untilListed: !listed && !memory.awaited,
	};
}

function fileManagerName(): string {
	return isMacPlatform() ? "Finder" : isWindowsPlatform() ? "File Explorer" : "File Manager";
}

function terminalName(): string {
	return isWindowsPlatform() ? "Command Prompt" : "Terminal";
}

/** Opens the session's artifact directory in the file manager or a terminal. */
function OpenArtifactsFolderButtons({ sessionId }: { sessionId: string }) {
	const { t } = useTranslation();
	const open = useOpenSessionArtifacts();
	const resetOpen = open.reset;
	useEffect(() => {
		if (!open.error) return;
		const timer = setTimeout(resetOpen, ERROR_CLEAR_MS);
		return () => clearTimeout(timer);
	}, [open.error, resetOpen]);
	const targets: { id: OpenArtifactsTargetId; label: string; icon: typeof FolderOpen }[] = [
		{ id: "file-manager", label: t("editor.openInTarget", { name: fileManagerName() }), icon: FolderOpen },
		{ id: "terminal", label: t("editor.openInTarget", { name: terminalName() }), icon: SquareTerminal },
	];
	return (
		<>
			{open.error ? (
				<span className="min-w-0 truncate text-caption text-destructive" role="alert" title={open.error.message}>
					{open.error.message}
				</span>
			) : null}
			{targets.map(({ id, label, icon: Icon }) => (
				<Tooltip key={id}>
					<TooltipTrigger asChild>
						<Button
							aria-label={label}
							disabled={open.isPending}
							onClick={() => open.mutate({ sessionId, targetId: id })}
							size="icon-sm"
							type="button"
							variant="ghost"
						>
							<Icon aria-hidden="true" className="size-icon-sm" />
						</Button>
					</TooltipTrigger>
					<TooltipContent side="bottom">{label}</TooltipContent>
				</Tooltip>
			))}
		</>
	);
}

// The zoom toolbar fades out this long after the last zoom or pointer visit.
const ZOOM_CONTROLS_IDLE_MS = 1_500;

/**
 * The open artifact's zoom, floating over the bottom of the preview: out, the
 * level (which resets to fit), and in. Shown while the artifact can zoom, and
 * only while in use: it appears when a file opens, on any zoom (pinch, its
 * buttons or the shortcuts), when the pointer nears the bottom edge (over a
 * local framed page, the page reports that through the controller), and when
 * the pointer reaches its own spot, then fades out once idle. Hover or
 * keyboard focus keeps it up. With a file's comment `threads`, it always shows.
 */
function ArtifactZoomControls({ controller, endRef, startRef, threads = false }: { controller: ArtifactZoomController; endRef?: (node: HTMLElement | null) => void; startRef?: (node: HTMLElement | null) => void; threads?: boolean }) {
	const { t } = useTranslation();
	const { available, zoom } = useArtifactZoomState(controller);
	const toolbarRef = useRef<HTMLDivElement>(null);
	const hideTimer = useRef<number | undefined>(undefined);
	const [shown, setShown] = useState(true);
	const [held, setHeld] = useState(false);
	const reveal = useCallback(() => {
		setShown(true);
		window.clearTimeout(hideTimer.current);
		hideTimer.current = window.setTimeout(() => setShown(false), ZOOM_CONTROLS_IDLE_MS);
	}, []);
	useEffect(() => () => window.clearTimeout(hideTimer.current), []);
	useEffect(() => {
		if (available) reveal();
	}, [available, reveal, zoom]);
	useEffect(() => {
		const area = toolbarRef.current?.parentElement;
		if (!available || !area) return;
		const onPointerMove = (event: PointerEvent) => {
			if (area.getBoundingClientRect().bottom - event.clientY <= ZOOM_CONTROLS_REVEAL_PX) reveal();
		};
		area.addEventListener("pointermove", onPointerMove);
		const unsubscribe = controller.onReveal(reveal);
		return () => {
			area.removeEventListener("pointermove", onPointerMove);
			unsubscribe();
		};
	}, [available, controller, reveal]);
	if (!available && !threads) return <span hidden ref={startRef} />;
	const visible = shown || held || threads;
	const release = () => {
		setHeld(false);
		reveal();
	};
	const controls = [
		{ label: t("artifacts.zoomOut"), icon: ZoomOut, disabled: zoom <= MIN_ARTIFACT_ZOOM, onClick: () => controller.step(-1) },
		{ label: t("artifacts.zoomIn"), icon: ZoomIn, disabled: zoom >= MAX_ARTIFACT_ZOOM, onClick: () => controller.step(1) },
	];
	const button = ({ label, icon: Icon, disabled, onClick }: (typeof controls)[number]) => (
		<Tooltip key={label}>
			<TooltipTrigger asChild>
				<Button aria-label={label} disabled={disabled} onClick={onClick} size="icon-sm" type="button" variant="quiet">
					<Icon aria-hidden="true" className="size-icon-sm" />
				</Button>
			</TooltipTrigger>
			<TooltipContent side="top">{label}</TooltipContent>
		</Tooltip>
	);
	return (
		<div
			aria-label={t("artifacts.zoom")}
			className={cn(
				"absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-px rounded-lg border border-(--color-border-overlay) bg-overlay p-0.5 text-popover-foreground shadow-(--shadow-popover)",
				"transition-opacity duration-(--duration-normal) ease-out motion-reduce:transition-none",
				// Hidden, it still takes the pointer: hovering where it sits brings it
				// back, even over a framed page whose own pointer moves never reach here.
				!visible && "opacity-0",
			)}
			data-state={visible ? "visible" : "hidden"}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget as Node | null)) release();
			}}
			onFocus={() => setHeld(true)}
			onPointerEnter={() => setHeld(true)}
			onPointerLeave={release}
			ref={toolbarRef}
			role="group"
		>
			<span className="contents" ref={startRef} />
			{available ? (
				<>
					{threads ? <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-border" /> : null}
					{button(controls[0])}
					<Tooltip>
						<TooltipTrigger asChild>
							<Button aria-label={t("artifacts.resetZoom")} className="min-w-10 px-1 tabular-nums" onClick={() => controller.reset()} size="sm" type="button" variant="quiet">
								{Math.round(zoom * 100)}%
							</Button>
						</TooltipTrigger>
						<TooltipContent side="top">{t("artifacts.resetZoom")}</TooltipContent>
					</Tooltip>
					{button(controls[1])}
				</>
			) : null}
			<span className="contents" ref={endRef} />
		</div>
	);
}

/**
 * The open file's view actions, in its name menu ahead of the file actions:
 * an HTML artifact's page or source, the file view's display modes and
 * actions (Edit, Add feedback), Open in AO Browser, and History. The menu
 * mounts this each time it opens, so it reads the file view's current actions.
 * The file actions always follow, so every group ends with a separator.
 */
function ArtifactViewMenuItems({ fileActions, history, onOpenInAOBrowser, page }: {
	fileActions: ArtifactMenuActions;
	history: ReactNode;
	onOpenInAOBrowser?: () => void;
	page?: { showingSource: boolean; onShowSource: (source: boolean) => void };
}) {
	const { t } = useTranslation();
	const actions = fileActions.current;
	const modes = actions.filter((action) => action.mode);
	const others = actions.filter((action) => !action.mode);
	const groups: { key: string; node: ReactNode }[] = [];
	if (page) {
		groups.push({ key: "page", node: (
			<DropdownMenuRadioGroup onValueChange={(value) => page.onShowSource(value === "source")} value={page.showingSource ? "source" : "page"}>
				<DropdownMenuRadioItem value="page"><Eye aria-hidden="true" />{t("files.rendered")}</DropdownMenuRadioItem>
				<DropdownMenuRadioItem value="source"><Code2 aria-hidden="true" />{t("chat.render.viewSource")}</DropdownMenuRadioItem>
			</DropdownMenuRadioGroup>
		) });
	}
	if (modes.length > 1) {
		groups.push({ key: "modes", node: (
			<DropdownMenuRadioGroup
				onValueChange={(value) => modes.find((mode) => mode.id === value)?.onSelect()}
				value={modes.find((mode) => mode.mode?.checked)?.id ?? ""}
			>
				{modes.map((mode) => (
					<DropdownMenuRadioItem disabled={mode.disabled} key={mode.id} value={mode.id}>{mode.icon}{mode.label}</DropdownMenuRadioItem>
				))}
			</DropdownMenuRadioGroup>
		) });
	}
	if (others.length > 0 || onOpenInAOBrowser) {
		groups.push({ key: "actions", node: (
			<>
				{others.map((action: ArtifactMenuAction) => (
					<DropdownMenuItem disabled={action.disabled} key={action.id} onSelect={action.onSelect}>{action.icon}{action.label}</DropdownMenuItem>
				))}
				{onOpenInAOBrowser ? (
					<DropdownMenuItem onSelect={onOpenInAOBrowser}><BrowserIcon aria-hidden="true" />{t("inspector.openInAOBrowser")}</DropdownMenuItem>
				) : null}
			</>
		) });
	}
	if (history) groups.push({ key: "history", node: history });
	// Each group ends with a separator from the file actions after it, so a menu
	// with none of these starts straight at the file actions.
	return groups.map(({ key, node }) => (
		<Fragment key={key}>
			{node}
			<DropdownMenuSeparator />
		</Fragment>
	));
}

const FULLSCREEN_FRAME_CLASS = "fixed inset-0 z-overlay flex flex-col bg-background outline-none";
const INLINE_FRAME_CLASS = "flex h-full min-h-0 flex-col outline-none";
/** Editors that take Escape themselves. */
const FULLSCREEN_ESCAPE_OWNERS = "[data-artifact-comment-ui] :is(form, textarea), [data-artifact-note-box], .cm-search, .cm-tooltip-autocomplete";
const FULLSCREEN_PORTAL_TARGETS = "[data-artifact-comment-ui], [data-radix-popper-content-wrapper], [role='menu'], [role='dialog'], [role='alertdialog'], [data-slot='dialog-overlay']";

function ArtifactViewerFrame({
	children,
	fullscreen,
	label,
	notesKey,
	onEngagedChange,
	onExitFullscreen,
	onKeyDown,
}: {
	children: ReactNode;
	fullscreen: boolean;
	label: string;
	/** The open file's notes: Escape closes their box, shown note and comment mode before full screen. */
	notesKey?: string;
	onEngagedChange?: (engaged: boolean) => void;
	onExitFullscreen: () => void;
	onKeyDown?: (event: KeyboardEvent) => void;
}) {
	const [frame] = useState(() => {
		const element = document.createElement("div");
		element.tabIndex = -1;
		return element;
	});
	const slotRef = useRef<HTMLDivElement>(null);
	const switchedRef = useRef(false);
	// Boxes go inside full screen, so they show over it and move with it.
	const overlay = useMemo(() => (fullscreen ? overlayInside(frame, frame) : null), [frame, fullscreen]);
	useLayoutEffect(() => () => {
		parkArtifactFramesInside(frame);
		frame.remove();
	}, [frame]);
	useEffect(() => {
		if (!onKeyDown) return;
		frame.addEventListener("keydown", onKeyDown);
		return () => frame.removeEventListener("keydown", onKeyDown);
	}, [frame, onKeyDown]);
	useEffect(() => {
		if (!onEngagedChange) return;
		let hovered = false;
		try {
			hovered = frame.matches(":hover");
		} catch {
			// A DOM without :hover support starts unhovered.
		}
		let reported: boolean | undefined;
		const update = () => {
			const engaged = hovered || frame.contains(document.activeElement);
			if (engaged === reported) return;
			reported = engaged;
			onEngagedChange(engaged);
		};
		const enter = () => { hovered = true; update(); };
		const leave = () => { hovered = false; update(); };
		const later = () => window.setTimeout(update, 0);
		frame.addEventListener("pointerenter", enter);
		frame.addEventListener("pointerleave", leave);
		frame.addEventListener("focusin", update);
		frame.addEventListener("focusout", later);
		window.addEventListener("blur", later);
		update();
		return () => {
			frame.removeEventListener("pointerenter", enter);
			frame.removeEventListener("pointerleave", leave);
			frame.removeEventListener("focusin", update);
			frame.removeEventListener("focusout", later);
			window.removeEventListener("blur", later);
			onEngagedChange(false);
		};
	}, [frame, onEngagedChange]);
	useLayoutEffect(() => {
		frame.className = fullscreen ? FULLSCREEN_FRAME_CLASS : INLINE_FRAME_CLASS;
		if (fullscreen) {
			frame.setAttribute("role", "dialog");
			frame.setAttribute("aria-modal", "true");
			frame.setAttribute("aria-label", label);
			frame.dataset.state = "open";
			frame.dataset.artifactFullscreen = "";
			moveElement(document.body, frame);
		} else {
			for (const name of ["role", "aria-modal", "aria-label", "data-state", "data-artifact-fullscreen"]) frame.removeAttribute(name);
			if (slotRef.current) moveElement(slotRef.current, frame);
		}
		commitArtifactFramesInside(frame);
		if (switchedRef.current || fullscreen) frame.focus({ preventScroll: true });
		switchedRef.current = true;
	}, [frame, fullscreen, label]);
	useEffect(() => {
		if (!fullscreen) return;
		const onEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented || !frame.contains(event.target as Node)) return;
			const target = event.target instanceof Element ? event.target : null;
			if (target?.closest(FULLSCREEN_ESCAPE_OWNERS)) return;
			const closed = closeOneNoteLayer(frame, notesKey);
			if (!closed && target?.closest("[data-artifact-comment-ui]")) return;
			event.preventDefault();
			if (!closed) onExitFullscreen();
		};
		const onFocusIn = (event: FocusEvent) => {
			const target = event.target;
			if (!(target instanceof Node) || frame.contains(target)) return;
			if (target instanceof Element && target.closest(FULLSCREEN_PORTAL_TARGETS)) return;
			frame.focus({ preventScroll: true });
		};
		document.addEventListener("keydown", onEscape);
		document.addEventListener("focusin", onFocusIn);
		return () => {
			document.removeEventListener("keydown", onEscape);
			document.removeEventListener("focusin", onFocusIn);
		};
	}, [frame, fullscreen, notesKey, onExitFullscreen]);
	useArtifactFrameEscape(fullscreen, () => frame, onExitFullscreen);
	return (
		<div className="h-full min-h-0" ref={slotRef} role="tabpanel">
			{createPortal(<ArtifactOverlayContext.Provider value={overlay}>{children}</ArtifactOverlayContext.Provider>, frame)}
		</div>
	);
}

/**
 * The open artifact's content: the live file, or a saved version in its place
 * while a saved version is being previewed. The live file stays mounted underneath, so
 * an edit in progress survives a look at an earlier version.
 */
function ArtifactViewerBody({
	active,
	artifact,
	artifactRoot,
	onAccessRefused,
	feedbackRequestKey,
	initialEditing,
	htmlSource,
	hostId,
	onFeedbackRequestConsumed,
	onPreviewVersion,
	previewVersion,
	readOnly,
	noFeedback = false,
	published = false,
	save,
	sendMessage,
	sessionId,
	toolbarHost,
	onEditingChange,
	menuActions,
	zoomController,
}: {
	/** False while the view is hidden: a video pauses then. */
	active: boolean;
	artifact: SessionArtifact;
	/** A cloud file's access prefix, which relative links resolve against. */
	artifactRoot?: string;
	/** Saves an edit to the control plane, for a cloud file. */
	save?: ArtifactSave;
	/** Takes a fresh access link for a cloud file whose link was refused. */
	onAccessRefused?: () => void;
	feedbackRequestKey?: number;
	initialEditing?: boolean;
	htmlSource: boolean;
	hostId?: string;
	onFeedbackRequestConsumed?: (key: number) => void;
	onPreviewVersion: (version: number | null) => void;
	previewVersion: number | null;
	readOnly: boolean;
	/** Offers no feedback to the worker, as for an archived session's files. */
	noFeedback?: boolean;
	/** The file has a published link: its comments are the published ones, so the local comments are off. */
	published?: boolean;
	/** Sends feedback to a cloud session's worker. */
	sendMessage?: (message: string) => Promise<void>;
	sessionId: string;
	toolbarHost: HTMLElement | null;
	onEditingChange?: (editing: boolean) => void;
	/** The view's zoom, applied by whichever of the file or its page is showing. */
	zoomController: ArtifactZoomController;
	/** The header's file menu, which the shown file view fills with its actions. */
	menuActions: ArtifactMenuActions;
}) {
	const restore = useRestoreArtifactVersion({ hostId, path: artifact.path, rawUrl: artifact.rawUrl, sessionId });
	const identity = useArtifactIdentity(artifact);
	const previewing = previewVersion !== null;
	const media = fileMediaKind(artifact.path);
	// Another host's page has no inline origin here; it is framed from its proxy's artifact origin, sandboxed.
	const remotePage = artifact.kind === "html" && hostId && hostId !== LOCAL_HOST ? artifact.rawUrl : undefined;
	const page = remotePage ?? (artifact.kind === "html" && artifact.inlineUrl && isInlineArtifactUrl(artifact.inlineUrl) ? artifact.inlineUrl : undefined);
	const showingPage = Boolean(page) && !htmlSource && !previewing;
	// The bar's threads are the live file's: hidden under an older version or the page, it keeps them to itself.
	const bar = useArtifactBar();
	// An error from one version's restore does not belong to the next one looked at.
	const resetRestore = restore.reset;
	useEffect(() => resetRestore(), [previewVersion, resetRestore]);
	const artifactOrigin = useMemo(() => {
		try {
			return artifact.rawUrl ? new URL(artifact.rawUrl).origin : undefined;
		} catch {
			return undefined;
		}
	}, [artifact.rawUrl]);
	return (
		<div className="flex h-full min-h-0">
			<div className="relative min-h-0 min-w-0 flex-1">
				{/* A hidden video or audio file would go on playing under the version shown. */}
				{previewing && media ? null : <div className={cn("h-full", (previewing || showingPage) && "hidden")}>
					<ArtifactBarContext.Provider value={previewing || showingPage ? null : bar}>
					<ArtifactZoomContext.Provider value={previewing || showingPage ? null : zoomController}>
					<ArtifactFileView
						active={active}
						artifact={identity}
						artifactName={artifact.name}
						initialEditing={initialEditing}
						artifactRoot={artifactRoot}
						onAccessRefused={onAccessRefused}
						feedbackRequestKey={showingPage ? undefined : feedbackRequestKey}
						hostId={hostId}
						onFeedbackRequestConsumed={onFeedbackRequestConsumed}
						path={artifact.path}
						rawUrl={artifact.rawUrl}
						readOnly={readOnly}
						noFeedback={noFeedback}
						published={published}
						commentsElsewhere={showingPage}
						save={save}
						sendMessage={sendMessage}
						sessionId={sessionId}
						toolbarHost={previewing || showingPage ? null : toolbarHost}
						menuActions={previewing || showingPage ? undefined : menuActions}
						onEditingChange={onEditingChange}
					/>
					</ArtifactZoomContext.Provider>
					</ArtifactBarContext.Provider>
				</div>}
				{showingPage && page && noFeedback ? (
					<ArtifactZoomContext.Provider value={zoomController}>
						{remotePage ? (
							<HostArtifactPageFrame cacheGroup={`host:${hostId}:${sessionId}:${artifact.path}`} cacheKey={`host:${hostId}:${sessionId}:${artifact.path}:${artifact.updatedAt}`} hostId={hostId} key={`${page}:${artifact.updatedAt}`} path={artifact.path} sessionId={sessionId} title={artifact.name} url={page} />
						) : (
							<ArtifactPageFrame key={`${page}:${artifact.updatedAt}`} owner={{ sessionId, path: artifact.path }} revision={artifact.updatedAt} src={page} title={artifact.name} />
						)}
					</ArtifactZoomContext.Provider>
				) : showingPage && page ? (
					<ArtifactZoomContext.Provider value={zoomController}>
						<ArtifactPageFeedback
							artifact={identity}
							feedbackRequestKey={feedbackRequestKey}
							hostId={hostId}
							menuActions={menuActions}
							name={artifact.name}
							onFeedbackRequestConsumed={onFeedbackRequestConsumed}
							path={artifact.path}
							published={published}
							sendMessage={sendMessage}
							sessionId={sessionId}
						>
							{remotePage ? (
								<HostArtifactPageFrame cacheGroup={`host:${hostId}:${sessionId}:${artifact.path}`} cacheKey={`host:${hostId}:${sessionId}:${artifact.path}:${artifact.updatedAt}`} hostId={hostId} key={`${page}:${artifact.updatedAt}`} path={artifact.path} sessionId={sessionId} title={artifact.name} url={page} />
							) : (
								<ArtifactPageFrame key={`${page}:${artifact.updatedAt}`} owner={{ sessionId, path: artifact.path }} revision={artifact.updatedAt} src={page} title={artifact.name} />
							)}
						</ArtifactPageFeedback>
					</ArtifactZoomContext.Provider>
				) : null}
				{previewing ? (
					<ArtifactVersionPreview
						active={active}
						artifactOrigin={artifactOrigin}
						hostId={hostId}
						onBack={() => onPreviewVersion(null)}
						onRestore={readOnly ? undefined : () => {
							if (previewVersion !== null) restore.mutate({ version: previewVersion }, { onSuccess: () => onPreviewVersion(null) });
						}}
						path={artifact.path}
						rawUrl={artifact.rawUrl}
						restoreError={restore.isError ? restore.error.message : undefined}
						restoring={restore.isPending}
						sessionId={sessionId}
						version={previewVersion}
					/>
				) : null}
			</div>
		</div>
	);
}

/** Paths each tracked file was renamed from, so a path one file left is not taken for another's. */
const ListedArtifactPathsContext = createContext<ListedArtifactPaths>({ paths: new Set(), renamedFrom: new Map() });

/** Kept the same object while the artifact's identity and version are unchanged. */
function useArtifactIdentity(artifact: SessionArtifact): ArtifactIdentity {
	const listed = useContext(ListedArtifactPathsContext);
	const context = artifactRenameContext(artifact, listed);
	const previousPaths = context.previousPaths.join("\u0000");
	const pathShared = context.pathShared;
	return useMemo(() => ({
		id: artifact.id,
		previousPaths: previousPaths ? previousPaths.split("\u0000") : [],
		version: artifact.updatedAt,
		...(pathShared ? { pathShared } : {}),
	}), [artifact.id, artifact.updatedAt, pathShared, previousPaths]);
}

function HostArtifactPageFrame({ cacheGroup, cacheKey, hostId, path, sessionId, title, url }: { cacheGroup: string; cacheKey: string; hostId?: string; path: string; sessionId: string; title: string; url: string }) {
	const { zoom } = useArtifactZoomTarget();
	return <HostArtifactFrame cacheGroup={cacheGroup} cacheKey={cacheKey} owner={{ sessionId, path, hostId }} title={title} url={url} zoom={zoom} />;
}

/**
 * The inspector's Artifacts view (its own inspector tab): every file in
 * the session's artifact directory. Files open in place of the gallery,
 * with isolated inline HTML previews and an optional full-screen view.
 */
export function SessionArtifactsView({
	active = true,
	hostId,
	onRequestConsumed,
	request,
	session,
}: {
	/** False while the inspector is closed or on another tab: a video pauses then. */
	active?: boolean;
	hostId?: string;
	onRequestConsumed?: (key: number) => void;
	request?: ArtifactOpenRequest | null;
	session: WorkspaceSession;
}) {
	const { t } = useTranslation();
	const openInBrowser = useContext(AppBrowserLinkContext);
	const remote = Boolean(hostId && hostId !== LOCAL_HOST);
	// A cloud file's URL comes from the session's short-lived access prefix.
	const artifacts = useMemo(
		() =>
			sortedArtifacts(session.artifactFiles ?? []).map((artifact) =>
				artifact,
			),
		[ session.artifactFiles],
	);
	// The grid lists deliverables only. `artifacts` stays whole, so a link to any
	// other file of the session still opens below.
	const listedArtifacts = useMemo(() => deliverableArtifacts(artifacts), [artifacts]);
	const livePreviewPaths = useMemo(() => new Set(
		listedArtifacts.filter((artifact) =>
			(artifact.kind === "html" && ((artifact.rawUrl && (artifact.inlineUrl || remote))))
			|| (/\.pdf$/i.test(artifact.path) && (artifact.rawUrl))
			|| ((fileMediaKind(artifact.path) === "video") && Boolean(artifact.rawUrl)),
		).slice(0, 4).map((artifact) => artifact.path),
	), [listedArtifacts, remote]);
	const uiKey = sessionUiKey(session.id, hostId);
	// A session with no chat box beside its artifacts (one in a terminal) gets the dock inline too.
	const hasChatSurface = useHasChatSurface(uiKey);
	// The view is keyed per session and mounts again with each return to the
	// tab or the session, so it starts as it was left, from the first frame.
	const [initial] = useState(() => initialArtifactsView(
		useUiStore.getState().inspectorSessions[uiKey]?.artifactsView,
		request,
		session.artifactFiles,
		Boolean(session.artifactFilesPending),
	));
	const [selectedPath, setSelectedPath] = useState<string | null>(initial.path);
	// A file a request opened before the session listed it, until the list has
	// it. Only that file gets the not-listed-yet note: one that leaves the list
	// later (deleted here or by the agent) is gone, not on its way.
	const [awaitedPath, setAwaitedPath] = useState<string | null>(initial.awaited ? initial.path : null);
	const [editingPath, setEditingPath] = useState<string | null>(null);
	// Share hides while the open file is being edited.
	const [editingFile, setEditingFile] = useState(false);
	// The zoom bar's slots on either side, where the open file's comment threads put their controls.
	const [barStart, setBarStart] = useState<HTMLElement | null>(null);
	const [barEnd, setBarEnd] = useState<HTMLElement | null>(null);
	const [barThreads, setBarThreads] = useState(false);
	const bar = useMemo(() => ({ start: barStart, end: barEnd, setThreads: setBarThreads }), [barEnd, barStart]);
	const [htmlSourcePath, setHtmlSourcePath] = useState<string | null>(initial.htmlSource ? initial.path : null);
	const [toolbarHost, setToolbarHost] = useState<HTMLElement | null>(null);
	const [fullscreen, setFullscreen] = useState(false);
	const [previewVersion, setPreviewVersion] = useState<number | null>(initial.previewVersion);
	// Comments show the published page in place of the local file, and close with the file.
	// The published link whose page has appeared: until then the local file
	// stays in view while the page loads, unseen, over it.
	const [zoomController] = useState(() => new ArtifactZoomController(initial.zoom));
	const [scrollMemory] = useState(() => new ArtifactScrollMemory(initial.scroll));
	// The open request this view last acted on; a return to the view does not act on it again.
	const handledRequestKey = useRef(initial.requestKey);
	// The shown file view's actions, which its name menu lists.
	const fileMenuActions = useRef<ArtifactMenuAction[]>([]);
	const [content, setContent] = useState<HTMLDivElement | null>(null);
	const [listPanel, setListPanel] = useState<HTMLDivElement | null>(null);
	// Who each published card's link opens for, so it is marked as on the Artifacts page.
	// A remote host's daemon lists no links: this computer's records mark its files.
	// Another member's cloud session files open view only: no edit, restore,
	// delete or copy of them (the control plane refuses the changes too).
	const owner = true;
	// An archived session's files are view only too: they can still be
	// previewed, shared, downloaded or deleted, but not edited, restored to an
	// older version, or sent to a worker that is no longer running.
	const archived = isArchivedSession(session);
	const dockSend = useMemo(() => (daemonSessionSender(session.id, hostId, t("remote.sendFailed"))), [ hostId, session.id, t]);

	// History and comments are per file: opening another one starts on its live
	// content, comments closed. The
	// view never changes session (it is keyed per session), so these reset only
	// when the reader moves on, never as it mounts with the view it was left at.
	const shownFile = useRef(selectedPath);
	useEffect(() => {
		if (shownFile.current === selectedPath) return;
		shownFile.current = selectedPath;
		setPreviewVersion(null);
	}, [selectedPath]);
	// Every file, and each look at its page, source or a version, opens at fit and at its top.
	const shownView = useRef(`${selectedPath}\n${htmlSourcePath}\n${previewVersion}`);
	useEffect(() => {
		const view = `${selectedPath}\n${htmlSourcePath}\n${previewVersion}`;
		if (shownView.current === view) return;
		shownView.current = view;
		zoomController.reset();
		scrollMemory.clear();
	}, [htmlSourcePath, previewVersion, scrollMemory, selectedPath, zoomController]);
	// Remembered as the view goes, for the next time it is shown. A layout
	// effect's cleanup runs before the file views' own effects let go of the
	// zoom, so it still reads the zoom they were showing.
	const leftAs = useRef({ selectedPath, awaitedPath, htmlSourcePath, previewVersion });
	useLayoutEffect(() => {
		leftAs.current = { selectedPath, awaitedPath, htmlSourcePath, previewVersion };
	});
	useLayoutEffect(() => () => {
		const { selectedPath: path, awaitedPath: awaited, htmlSourcePath: source, previewVersion: version } = leftAs.current;
		const zoom = zoomController.getZoom();
		const scroll = scrollMemory.current();
		useUiStore.getState().setArtifactsView(uiKey, {
			path,
			...(path !== null && awaited === path ? { awaited: true } : {}),
			...(path !== null && source === path ? { htmlSource: true } : {}),
			...(path !== null && version !== null ? { previewVersion: version } : {}),
			...(path !== null && zoom !== 1 ? { zoom } : {}),
			...(scroll ? { scroll } : {}),
			...(handledRequestKey.current !== undefined ? { requestKey: handledRequestKey.current } : {}),
		});
	}, [scrollMemory, uiKey, zoomController]);
	const onViewerKeyDown = useCallback((event: KeyboardEvent) => {
		const action = zoomShortcut(event, isMacPlatform());
		if (!action || event.defaultPrevented || !zoomController.hasTarget()) return;
		// Ahead of the app menu's own zoom, which would scale the whole window.
		// In the desktop app main claims the chord first while the viewer is
		// engaged (below); this covers the same keys anywhere else.
		event.preventDefault();
		applyZoomShortcut(zoomController, action);
	}, [zoomController]);
	// While a viewer that can zoom is under the pointer or holds focus (also
	// inside a framed page, whose keys never reach this view), main claims
	// Cmd+=/-/0 ahead of the app menu and sends them here.
	const viewerEngaged = useRef(false);
	const reportEngaged = useCallback(() => {
		aoBridge.artifactZoom.setEngaged(viewerEngaged.current && zoomController.hasTarget());
	}, [zoomController]);
	const onViewerEngagedChange = useCallback((engaged: boolean) => {
		viewerEngaged.current = engaged;
		reportEngaged();
	}, [reportEngaged]);
	useEffect(() => {
		const unsubscribe = zoomController.subscribe(reportEngaged);
		const stopShortcuts = aoBridge.artifactZoom.onShortcut((action) => {
			if (zoomController.hasTarget()) applyZoomShortcut(zoomController, action);
		});
		return () => {
			unsubscribe();
			stopShortcuts();
			aoBridge.artifactZoom.setEngaged(false);
		};
	}, [reportEngaged, zoomController]);
	const exitFullscreen = useMemo(() => () => setFullscreen(false), []);
	// A file left open whose session's list was still loading on return, until the list settles.
	const untilListed = useRef(Boolean(initial.untilListed));
	useEffect(() => {
		if (!request || request.key === handledRequestKey.current) return;
		handledRequestKey.current = request.key;
		// The requested file replaces one left open, so a list that settles in
		// the same render does not let go of the request in its place.
		untilListed.current = false;
		setEditingPath(null);
		setHtmlSourcePath(null);
		setPreviewVersion(null);
		setSelectedPath(request.path);
		setAwaitedPath(request.path);
	}, [request]);

	// A file renamed while it is open, or opened by a link from before its
	// rename, is found by the path it had.
	const listed = selectedPath === null ? undefined : artifactAtPath(artifacts, selectedPath);
	const listedPaths = useMemo(() => listArtifactPaths(artifacts), [artifacts]);
	// Notes on a file renamed while it was not open take the name it has now.
	const notesHost = hostId;
	useEffect(() => useArtifactCommentsStore.getState().follow(session.id, notesHost, artifacts), [artifacts, notesHost, session.id]);
	// The awaited file is listed once the lookup finds it, under its own path
	// or, renamed since the link was written, under a new one.
	if (awaitedPath !== null && listed) setAwaitedPath(null);
	useEffect(() => {
		if (listed && listed.path !== selectedPath) setSelectedPath(listed.path);
	}, [listed, selectedPath]);
	// A file left open whose session's list was still loading on return: once
	// the list is in without it, it was deleted meanwhile, and the list stays,
	// even if a file by that name comes back later.
	const listPending = Boolean(session.artifactFilesPending);
	useEffect(() => {
		if (!untilListed.current || (!listed && listPending)) return;
		untilListed.current = false;
		if (!listed && selectedPath !== null && selectedPath !== awaitedPath) setSelectedPath(null);
	}, [awaitedPath, listPending, listed, selectedPath]);
	// An open cloud file keeps the URL it opened with while the access prefix
	// is refreshed, so the refresh does not reload it.
	const selected = listed;
	const artifactRow = (artifact: SessionArtifact): ArtifactRow => {
		return {
			...artifact,
			sessionId: session.id,
			sessionTitle: session.title ?? "",
			hostId,
		};
	};
	const openArtifact = (artifact: Pick<SessionArtifact, "path">) => {
		setEditingPath(null);
		setHtmlSourcePath(null);
		setSelectedPath(artifact.path);
	};
	// Each file shown counts as an open, for the composer's and palette's Recently opened.
	useEffect(() => {
		if (selectedPath) recordArtifactOpened(artifactKey({ sessionId: session.id, path: selectedPath, hostId: hostId && hostId !== LOCAL_HOST ? hostId : undefined }));
	}, [selectedPath, session.id, hostId]);
	// Follow a requested file before it appears in the list too: the stream's
	// ready event rereads files written before the view opened, and later file
	// changes refresh the list so the pending path can resolve.
	useArtifactFileChanges(session, Boolean(selected || (awaitedPath !== null && selectedPath === awaitedPath)) && !hostId);
	// Versions are read back as text or, from a daemon that can, by the media
	// viewers, so a cloud media file and any other binary file, such as an
	// archive, get no History. This shares the viewer's cached read of the file, which for a
	// cloud file also shows when its access link was refused.
	const selectedFile = useQuery({
		...sessionArtifactFileQueryOptions(session.id, selected?.path ?? "", selected?.rawUrl, t("files.error.loadArtifact")),
		// A cloud page is framed, not read, until its source is shown.
		enabled: Boolean(selected),
	});
	const hostServesMediaVersions = useHostServesMediaVersions({
		enabled: Boolean(hostId && selected && fileMediaKind(selected.path)),
		hostId,
		path: selected?.path ?? "",
		sessionId: session.id,
	});
	useEffect(() => {
		if (!selected) setFullscreen(false);
	}, [selected]);
	// A trackpad pinch arrives as a wheel event with ctrlKey: it zooms the
	// artifact, never the app. A page's own pinch comes through its frame.
	useEffect(() => {
		if (!content) return;
		const onWheel = (event: WheelEvent) => {
			if (!event.ctrlKey) return;
			event.preventDefault();
			if (zoomController.hasTarget()) zoomController.zoomBy(wheelZoomFactor(event), { clientX: event.clientX, clientY: event.clientY });
		};
		content.addEventListener("wheel", onWheel, { passive: false });
		return () => content.removeEventListener("wheel", onWheel);
	}, [content, zoomController]);
	const hasHtmlPreview = Boolean(selected && selected.kind === "html" && ((remote ? Boolean(selected.rawUrl) : selected.inlineUrl && isInlineArtifactUrl(selected.inlineUrl))));
	const showingHtmlSource = selected !== undefined && htmlSourcePath === selected.path;
	// A page scrolls inside its frame, which reports and restores its own
	// scroll; the file view, a PDF and the list scroll here. A saved version is
	// a passing look and opens at its top.
	const showingPage = hasHtmlPreview && !showingHtmlSource && previewVersion === null;
	useArtifactScrollRestore(content, scrollMemory, Boolean(selected) && !showingPage && previewVersion === null);
	useArtifactScrollRestore(listPanel, scrollMemory, selectedPath === null);
	// Only the cards in view and near it are built; the list itself scrolls.
	const grid = useVirtualGridRows(listedArtifacts.length);
	if (selected) {
		const browserUrl = openInBrowser && previewVersion === null ? selected.previewUrl : undefined;
		// Comments: a published Markdown or HTML file, for whoever sees its Publish button (its owner).
		const commentsKind = artifactCommentsKind(selected.path);
		// Comment mode is only for files where it picks something; selecting text or lines needs no mode.
		const localCommentButton = commentsKind !== null && localCommentsPickable(selected.path) && !archived && !editingFile && previewVersion === null && !showingHtmlSource;
		return (
			<ArtifactBarContext.Provider value={bar}>
			<ArtifactViewerFrame fullscreen={fullscreen} label={selected.name} notesKey={artifactCommentsKey(session.id, selected.path, hostId, selected.id)} onEngagedChange={onViewerEngagedChange} onExitFullscreen={exitFullscreen} onKeyDown={onViewerKeyDown}>
				{/* One header row: back, the file's name menu (its view and file actions), an edit's Save, Share, and full screen. */}
				<div
					className="flex min-h-9 shrink-0 items-center gap-1 border-b border-border bg-background px-1"
					data-artifact-fullscreen-header={fullscreen ? "" : undefined}
				>
					{fullscreen ? null : (
						<Button
							aria-label={t("artifacts.back")}
							onClick={() => setSelectedPath(null)}
							size="icon-sm"
							type="button"
							variant="ghost"
						>
							<ChevronLeft aria-hidden="true" className="size-icon-sm" />
						</Button>
					)}
					<ArtifactActionsMenu artifact={selected} viewingHistoricalVersion={previewVersion !== null} downloadUrl={listed?.rawUrl} className="w-fit min-w-0 max-w-full shrink justify-start" hostId={hostId} key={selected.path} notesPathShared={artifactRenameContext(selected, listedPaths).pathShared} session={session}>
						<ArtifactViewMenuItems
							fileActions={fileMenuActions}
							history={(fileMediaKind(selected.path) ? (hostId && !hostServesMediaVersions) : selectedFile.data?.binary) ? null : (
								<ArtifactHistoryMenu fallbackHarness={session.provider} hostId={hostId} onSelect={setPreviewVersion} path={selected.path} selectedVersion={previewVersion} sessionId={session.id} />
							)}
							onOpenInAOBrowser={browserUrl ? () => { setFullscreen(false); openInBrowser?.(browserUrl); } : undefined}
							page={hasHtmlPreview && previewVersion === null ? { showingSource: showingHtmlSource, onShowSource: (source) => setHtmlSourcePath(source ? selected.path : null) } : undefined}
						/>
					</ArtifactActionsMenu>
					{/* The name sizes to its text; the rest of the row stays empty. */}
					<div aria-hidden="true" className="min-w-0 flex-1" />
					<div className={cn("flex shrink-0 items-center gap-0.5", fullscreen && "gap-1")}>
						<div className="flex shrink-0 items-center" ref={setToolbarHost} />
						{localCommentButton ? (
							// Not published: comments wait here, for this session's agent, until sent.
							<LocalArtifactCommentsButton queueKey={artifactCommentsKey(session.id, selected.path, hostId, selected.id)} />
						) : null}
						<Tooltip>
							<TooltipTrigger asChild>
								<Button
									aria-label={t(fullscreen ? "common.returnToPanel" : "common.maximize")}
									aria-pressed={fullscreen}
									onClick={() => { setFullscreen((current) => !current); }}
									size="icon-sm"
									type="button"
									variant="quiet"
								>
									{fullscreen ? <Minimize2 aria-hidden="true" className="size-icon-sm" /> : <Maximize2 aria-hidden="true" className="size-icon-sm" />}
								</Button>
							</TooltipTrigger>
							<TooltipContent side="bottom">{t(fullscreen ? "common.returnToPanel" : "common.maximize")}</TooltipContent>
						</Tooltip>
					</div>
				</div>
				<div className="relative min-h-0 flex-1" ref={setContent}>
					{/* Only the body: the floating Find bar then sits below the header's actions. */}
					<ArtifactFindScope identity={`${session.id}:${selected.path}:${previewVersion ?? "live"}:${showingHtmlSource}`} enabled={!hostId} className="relative h-full min-h-0 min-w-0">
					{false ? null : (
						<ArtifactScrollMemoryContext.Provider value={showingPage && !remote ? scrollMemory : null}>
						<ListedArtifactPathsContext.Provider value={listedPaths}>
						<ArtifactViewerBody
							active={active}
							artifact={selected}
							htmlSource={showingHtmlSource}
							initialEditing={editingPath === selected.path && Boolean(selectedFile.data?.editable && selectedFile.data?.fileFingerprint) && !selectedFile.data?.binary && !selectedFile.data?.contentTruncated}
							artifactRoot={undefined}
							onAccessRefused={undefined}
							feedbackRequestKey={request?.feedback && request.path === selected.path ? request.key : undefined}
							hostId={hostId}
							onFeedbackRequestConsumed={onRequestConsumed}
							onPreviewVersion={setPreviewVersion}
							previewVersion={previewVersion}
							readOnly={!owner || archived}
							noFeedback={archived}
							save={undefined}
							sendMessage={undefined}
							sessionId={session.id}
							toolbarHost={toolbarHost}
							onEditingChange={setEditingFile}
							zoomController={zoomController}
							menuActions={fileMenuActions}
						/>
						</ListedArtifactPathsContext.Provider>
						</ArtifactScrollMemoryContext.Provider>
					)}
					<ArtifactZoomControls controller={zoomController} endRef={setBarEnd} startRef={setBarStart} threads={barThreads} />
					</ArtifactFindScope>
				</div>
				{/* Full screen hides the session's chat, and a session in a terminal has none: its notes
				    and a line to the agent come along. */}
				{/* Only where the file takes notes for the agent: not while its published comments are here. */}
				{(fullscreen || !hasChatSurface) && owner && !archived ? (
					<ArtifactChatDock hostId={hostId} maxBytes={DAEMON_SEND_MAX_BYTES} onOpenSession={fullscreen ? exitFullscreen : undefined} send={dockSend} sessionId={session.id} />
				) : null}
			</ArtifactViewerFrame>
			</ArtifactBarContext.Provider>
		);
	}

	return (
		<div className="flex h-full min-h-0 min-w-0 flex-col" ref={setListPanel} role="tabpanel">
			<div className="flex h-8 shrink-0 items-center gap-0.5 pl-3 pr-1 text-sm text-muted-foreground">
				<span className="min-w-0 flex-1 truncate">{t("artifacts.title")}</span>
				{/* The artifact directory is on this machine only for a local session. */}
				{!hostId && artifacts.length > 0 ? <OpenArtifactsFolderButtons sessionId={session.id} /> : null}
			</div>
			{/* A file opened by its path (a chat link to one the agent just wrote)
			    shows once the session lists it; until then, say so rather than
			    leave the gallery as if nothing was asked. */}
			{selectedPath !== null && selectedPath === awaitedPath ? (
				<PanelMessage action={<Button onClick={() => setSelectedPath(null)} size="sm" type="button" variant="secondary">{t("artifacts.back")}</Button>}>
					{t("artifacts.notListedYet", { name: selectedPath })}
				</PanelMessage>
			) : artifacts.length === 0 ? (
				<PanelMessage>{t("artifacts.sessionEmpty")}</PanelMessage>
			) : (
				<ul ref={grid.listRef} data-artifact-scroll="" className="board-scrollbar grid min-h-0 flex-1 grid-cols-2 content-start gap-3 overflow-y-auto px-3 pb-3 pt-1">
					<GridSpacer height={grid.before} />
					{listedArtifacts.slice(grid.start, grid.end).map((artifact) => {
						const row = artifactRow(artifact);
						return (
							<ArtifactGalleryCard
								key={artifact.path}
								panelVisible={active}
								row={row}
								previewLive={active && livePreviewPaths.has(artifact.path)}
								// Every card here belongs to this session, so only its time shows.
								context=""
								onPreview={() => openArtifact(artifact)}
								// File actions would reach only the one file a bundle's row opens.
								actions={artifact.bundle ? null : <ArtifactActionsMenu
									artifact={artifact}
									hostId={hostId}
									notesPathShared={artifactRenameContext(artifact, listedPaths).pathShared}
									session={session}
									iconOnly
									variant="sidebar"
									onEdit={() => { setEditingPath(artifact.path); setHtmlSourcePath(artifact.path); setSelectedPath(artifact.path); }}
									className="bg-[var(--solid-bg-secondary,var(--color-bg-secondary))] hover:bg-[var(--solid-accent,var(--accent))] dark:hover:bg-[var(--solid-accent,var(--accent))] transition-none duration-0 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100"
								/>}
							/>
						);
					})}
					<GridSpacer height={grid.after} />
				</ul>
			)}
		</div>
	);
}
