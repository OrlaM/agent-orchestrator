vi.mock("./HostArtifactFrame", () => ({
	HostArtifactFrame: ({ url }: { url: string }) => <div data-testid="host-frame" data-source="host" {...{ src: url }}>{url}</div>,
}));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { artifactCommentsKey, useArtifactCommentsStore } from "../stores/artifact-comments-store";
import { useUiStore } from "../stores/ui-store";
import { aoBridge } from "../lib/bridge";
import { apiClient } from "../lib/api-client";
import { isMacPlatform } from "../lib/platform";

// The zoom chord is Cmd on macOS and Ctrl elsewhere, never both, as in the app menu.
const primaryModifier = () => (isMacPlatform() ? { metaKey: true } : { ctrlKey: true });
import type { SessionArtifact, WorkspaceSession } from "../types/workspace";
import { AppBrowserLinkContext } from "./AppLink";
import { initialArtifactsView, SessionArtifactsView } from "./SessionArtifactsView";
import { TooltipProvider } from "./ui/tooltip";
// Sessions here are chats, whose chat box is beside their artifacts, unless a test says otherwise.
const chatComposer = vi.hoisted(() => ({ open: true }));
vi.mock("../lib/chat-context-bus", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/chat-context-bus")>()), useHasChatSurface: () => chatComposer.open }));

// Share is offered only where the control plane serves share links.
vi.mock("../hooks/useSettings", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../hooks/useSettings")>();
	return {
		...actual,
		useSettings: (...args: Parameters<typeof actual.useSettings>) => {
			const result = actual.useSettings(...args);
			return { ...result, settings: { ...result.settings } as NonNullable<typeof result.settings> };
		},
	};
});
const { artifactFileChangesMock, capturedSave, deleteArtifactMock, openPreviewMock, } = vi.hoisted(() => ({
	artifactFileChangesMock: vi.fn(),
	capturedSave: { current: undefined as ((input: { content: string; expectedFileFingerprint: string; path: string }) => Promise<unknown>) | undefined },
	createArtifactAccessMock: vi.fn(),
	listArtifactsMock: vi.fn(),
	sendSessionMessageMock: vi.fn(),
	deleteArtifactMock: vi.fn(),
	openPreviewMock: vi.fn(),
}));

vi.mock("../hooks/useSessionWorkspaceFiles", () => ({
	deleteSessionArtifactFile: deleteArtifactMock,
	sessionArtifactFileQueryOptions: (sessionId: string, path: string) => ({
		queryKey: ["artifact-file", sessionId, path],
		queryFn: async () => (/\.(png|zip)$/.test(path) ? { binary: true, content: "" } : { content: `contents of ${path}`, editable: true, fileFingerprint: "fingerprint" }),
	}),
}));
vi.mock("../hooks/useArtifactFileChanges", () => ({ useArtifactFileChanges: artifactFileChangesMock }));
const { hostServesMediaVersionsMock } = vi.hoisted(() => ({ hostServesMediaVersionsMock: vi.fn(() => false) }));
vi.mock("../hooks/useArtifactVersions", async (importOriginal) => ({
	...(await importOriginal<typeof import("../hooks/useArtifactVersions")>()),
	useHostServesMediaVersions: hostServesMediaVersionsMock,
}));
// These tests are about the live preview a card draws before it is cached; the cached image path has its own tests.
vi.mock("./ArtifactSnapshotThumbnail", async () => {
	const { ArtifactThumbnail } = await import("./ArtifactThumbnail");
	return { ArtifactSnapshotThumbnail: ArtifactThumbnail };
});
vi.mock("./ArtifactFileView", async () => {
	const { useArtifactOverlay } = await import("./artifact-comments/artifact-overlay");
	const { useArtifactBar } = await import("./artifact-comments/artifact-bar");
	// Whether the file view may put its threads in the viewer's bar.
	const BarProbe = () => <span data-bar={useArtifactBar() ? "true" : "false"} data-testid="bar-probe" />;
	return {
	ArtifactFileView: ({ active = true, commentsElsewhere, feedbackRequestKey, initialEditing, onEditingChange, path, published, rawUrl, readOnly, save, sendMessage }: { active?: boolean; commentsElsewhere?: boolean; published?: boolean; feedbackRequestKey?: number; initialEditing?: boolean; onEditingChange?: (editing: boolean) => void; path: string; rawUrl?: string; readOnly?: boolean; save?: typeof capturedSave.current; sendMessage?: (message: string) => Promise<void> }) => (capturedSave.current = save,
		<div data-active={active ? "true" : "false"} data-editing={initialEditing ? "true" : "false"} data-feedback-key={feedbackRequestKey ?? ""} data-published={published ? "true" : "false"} data-comments-elsewhere={commentsElsewhere ? "true" : "false"} data-raw-url={rawUrl ?? ""} data-read-only={readOnly ? "true" : "false"} data-saves={save ? "true" : "false"} data-artifact-scroll="" data-testid="artifact-view" data-overlay={useArtifactOverlay().container === document.body ? "window" : "frame"}>
			{`viewer:${path}`}
			<BarProbe />
			<button type="button" onClick={() => onEditingChange?.(true)}>start editing</button>
			<button type="button" onClick={() => onEditingChange?.(false)}>stop editing</button>
			{sendMessage ? <button type="button" onClick={() => void sendMessage("looks good")}>send feedback</button> : null}
		</div>
	),
	};
});

const artifacts: SessionArtifact[] = [
	{ kind: "markdown", name: "notes.md", path: "notes.md", size: 12, updatedAt: "2026-09-22T00:00:00Z", registered: true },
	{ kind: "html", name: "report.html", path: "report.html", previewUrl: "http://artifact.localhost/report.html", inlineUrl: "http://ao-inline-artifact.sess-1.localhost/report.html", size: 20, updatedAt: "2026-09-23T00:00:00Z", registered: true },
	{ kind: "file", name: "plan.md", path: "reports/plan.md", size: 20, updatedAt: "2026-09-21T00:00:00Z", registered: true },
];

function session(artifactFiles: SessionArtifact[] = artifacts): WorkspaceSession {
	return { id: "sess-1", artifactFiles } as WorkspaceSession;
}

function renderView(ui: ReactNode) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const wrap = (node: ReactNode) => (
		<QueryClientProvider client={client}>
			<TooltipProvider>{node}</TooltipProvider>
		</QueryClientProvider>
	);
	const view = render(wrap(ui));
	return { ...view, client, rerender: (next: ReactNode) => view.rerender(wrap(next)) };
}

beforeEach(() => {
	// The view remembers how each session left it; every test starts with none.
	useUiStore.setState({ inspectorSessions: {} });
	vi.stubGlobal("IntersectionObserver", class {
		constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
		observe() { this.callback([{ isIntersecting: true }]); }
		disconnect() {}
	});
});
afterEach(() => vi.unstubAllGlobals());

describe("SessionArtifactsView", () => {
	beforeEach(() => {
		openPreviewMock.mockReset();
		deleteArtifactMock.mockReset().mockResolvedValue(undefined);
		artifactFileChangesMock.mockReset();
	});

	it("follows an open local file's changes on disk only while it is open", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		expect(artifactFileChangesMock).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sess-1" }), false);

		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes.md");
		expect(artifactFileChangesMock).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sess-1" }), true);

		await userEvent.click(screen.getByRole("button", { name: "Back to artifacts" }));
		expect(artifactFileChangesMock).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sess-1" }), false);
	});

	it("lists only the registered files, and still opens another file by its link", () => {
		const files: SessionArtifact[] = [
			{ kind: "html", name: "brand.html", path: "brand.html", size: 20, updatedAt: "2026-09-23T00:00:00Z", registered: true },
			{ kind: "markdown", name: "draft.md", path: "draft.md", size: 12, updatedAt: "2026-09-24T00:00:00Z" },
			{ kind: "file", name: "a.png", path: "assets/a.png", size: 20, updatedAt: "2026-09-25T00:00:00Z" },
		];
		const { unmount } = renderView(<SessionArtifactsView session={session(files)} />);
		expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(1);
		expect(screen.getByRole("button", { name: /^brand\.html/ })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^draft\.md/ })).not.toBeInTheDocument();
		unmount();

		renderView(<SessionArtifactsView request={{ key: 1, path: "assets/a.png" }} session={session(files)} />);
		expect(screen.queryByText("No artifacts")).not.toBeInTheDocument();
		expect(screen.queryByRole("list")).not.toBeInTheDocument();
	});

	it("keeps a renamed file open, and opens it by a link from before the rename", () => {
		const before: SessionArtifact[] = [
			{ id: "art-1", kind: "markdown", name: "draft.md", path: "draft.md", size: 12, updatedAt: "2026-09-24T00:00:00Z", registered: true },
		];
		const after: SessionArtifact[] = [
			{ id: "art-1", kind: "markdown", name: "summary.md", path: "final/summary.md", size: 12, updatedAt: "2026-09-24T00:00:00Z", registered: true, previousPaths: ["draft.md"] },
		];
		const view = renderView(<SessionArtifactsView request={{ key: 1, path: "draft.md" }} session={session(before)} />);
		expect(screen.getByRole("button", { name: "draft.md" })).toBeInTheDocument();
		view.rerender(<SessionArtifactsView request={{ key: 1, path: "draft.md" }} session={session(after)} />);
		expect(screen.getByRole("button", { name: "summary.md" })).toBeInTheDocument();
		view.unmount();

		renderView(<SessionArtifactsView request={{ key: 2, path: "draft.md" }} session={session(after)} />);
		expect(screen.getByRole("button", { name: "summary.md" })).toBeInTheDocument();
	});

	it("keeps a page's unsent comments with it through a rename", async () => {
		// Written before AO tracked the page: kept by its path.
		const byPath = artifactCommentsKey("sess-1", "draft.html");
		useArtifactCommentsStore.getState().addThread(byPath, { sessionId: "sess-1", path: "draft.html", name: "draft.html" }, { place: { kind: "file" }, body: "Tighten the intro" });
		const after: SessionArtifact[] = [
			{ id: "art-1", kind: "html", name: "summary.html", path: "final/summary.html", inlineUrl: "http://ao-inline-artifact.sess-1.localhost/final/summary.html", size: 12, updatedAt: "2026-09-25T00:00:00Z", registered: true, previousPaths: ["draft.html"] },
		];
		const byId = artifactCommentsKey("sess-1", "final/summary.html", undefined, "art-1");
		try {
			renderView(<SessionArtifactsView request={{ key: 1, path: "final/summary.html" }} session={session(after)} />);
			await waitFor(() => expect(useArtifactCommentsStore.getState().pending[byId]?.threads?.map((thread) => thread.comments[0]!.body)).toEqual(["Tighten the intro"]));
			expect(useArtifactCommentsStore.getState().pending[byId]).toMatchObject({ path: "final/summary.html", name: "summary.html", artifactId: "art-1" });
			expect(useArtifactCommentsStore.getState().pending[byPath]).toBeUndefined();
			expect(await screen.findByTestId("local-artifact-comments-count")).toHaveTextContent("1");
			expect(screen.getByRole("button", { name: /Comments, 1 open$/ })).toBeInTheDocument();
		} finally {
			useArtifactCommentsStore.setState({ pending: {}, sending: [], pickingFor: null, shown: null });
		}
	});

	it("leaves comments on a file now at a page's old path with that file", async () => {
		// The agent renamed draft.html, then wrote a new draft.html; this comment is on the new one.
		const newcomer = artifactCommentsKey("sess-1", "draft.html");
		useArtifactCommentsStore.getState().add(newcomer, { sessionId: "sess-1", path: "draft.html", name: "draft.html" }, { place: { kind: "file" }, feedback: "On the new draft" });
		const files: SessionArtifact[] = [
			{ id: "art-1", kind: "html", name: "summary.html", path: "final/summary.html", inlineUrl: "http://ao-inline-artifact.sess-1.localhost/final/summary.html", size: 12, updatedAt: "2026-09-25T00:00:00Z", registered: true, previousPaths: ["draft.html"] },
			{ kind: "html", name: "draft.html", path: "draft.html", inlineUrl: "http://ao-inline-artifact.sess-1.localhost/draft.html", size: 12, updatedAt: "2026-09-26T00:00:00Z", registered: true },
		];
		try {
			renderView(<SessionArtifactsView request={{ key: 1, path: "final/summary.html" }} session={session(files)} />);
			expect(await screen.findByTestId("local-artifact-comments-count").catch(() => null)).toBeNull();
			expect(useArtifactCommentsStore.getState().pending[newcomer]?.comments).toHaveLength(1);
		} finally {
			useArtifactCommentsStore.setState({ pending: {}, sending: [], pickingFor: null, shown: null });
		}
	});

	it("leaves notes kept under a path another file was renamed from where they are when the tracked file now at that path opens", async () => {
		// Kept by path, before AO tracked either file: they may be on the file renamed away or on the new one.
		const byPath = artifactCommentsKey("sess-1", "draft.html");
		useArtifactCommentsStore.getState().add(byPath, { sessionId: "sess-1", path: "draft.html", name: "draft.html" }, { place: { kind: "file" }, feedback: "Whose is this?" });
		const renamed: SessionArtifact = { id: "X", kind: "html", name: "final.html", path: "final.html", inlineUrl: "http://ao-inline-artifact.sess-1.localhost/final.html", size: 12, updatedAt: "2026-09-25T00:00:00Z", registered: true, previousPaths: ["draft.html"] };
		const newcomer: SessionArtifact = { id: "Y", kind: "html", name: "draft.html", path: "draft.html", inlineUrl: "http://ao-inline-artifact.sess-1.localhost/draft.html", size: 12, updatedAt: "2026-09-26T00:00:00Z", registered: true };
		const byY = artifactCommentsKey("sess-1", "draft.html", undefined, "Y");
		try {
			const view = renderView(<SessionArtifactsView request={{ key: 1, path: "draft.html" }} session={session([renamed, newcomer])} />);
			await screen.findByRole("button", { name: "draft.html" });
			await new Promise((resolve) => setTimeout(resolve, 50));
			expect(useArtifactCommentsStore.getState().pending[byPath]?.comments.map((comment) => comment.feedback)).toEqual(["Whose is this?"]);
			expect(useArtifactCommentsStore.getState().pending[byY]).toBeUndefined();
			expect(screen.queryByTestId("local-artifact-comments-count")).not.toBeInTheDocument();
			view.unmount();

			// With no other file renamed from its path, the file at that path takes them.
			renderView(<SessionArtifactsView request={{ key: 2, path: "draft.html" }} session={session([newcomer])} />);
			await waitFor(() => expect(useArtifactCommentsStore.getState().pending[byY]?.comments.map((comment) => comment.feedback)).toEqual(["Whose is this?"]));
			expect(useArtifactCommentsStore.getState().pending[byPath]).toBeUndefined();
		} finally {
			useArtifactCommentsStore.setState({ pending: {}, sending: [], pickingFor: null, shown: null });
		}
	});

	it("falls back to the root files when nothing is registered", () => {
		const files: SessionArtifact[] = [
			{ kind: "html", name: "brand.html", path: "brand.html", size: 20, updatedAt: "2026-09-23T00:00:00Z" },
			{ kind: "file", name: "a.png", path: "assets/a.png", size: 20, updatedAt: "2026-09-25T00:00:00Z" },
		];
		renderView(<SessionArtifactsView session={session(files)} />);
		expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(1);
	});

	it("lists a bundle as one card with no file actions", () => {
		const files: SessionArtifact[] = [
			{ kind: "file", name: "icon.json", path: "app.icon/icon.json", size: 20, updatedAt: "2026-09-23T00:00:00Z", registered: true },
			{ kind: "file", name: "mark.png", path: "app.icon/mark.png", size: 20, updatedAt: "2026-09-23T00:00:00Z", registered: true },
		];
		renderView(<SessionArtifactsView session={session(files)} />);
		expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(1);
		expect(screen.getByRole("button", { name: /^app\.icon/ })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /actions/i })).not.toBeInTheDocument();
	});

	it("lists every registered artifact newest first", () => {
		renderView(<SessionArtifactsView session={session()} />);

		expect(within(screen.getByRole("list")).getAllByRole("listitem").map((item) => within(item).getAllByRole("button")[0].textContent)).toEqual([
			expect.stringContaining("report.html"),
			expect.stringContaining("notes.md"),
			expect.stringContaining("plan.md"),
		]);
	});

	it("shares the sidebar gallery's four live previews between pages and local videos, and unloads them while hidden", async () => {
		vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
		const names = ["no-url.mp4", "clip-0.mp4", "page.html", "clip-1.webm", "clip-2.mov", "clip-3.mp4"];
		const files: SessionArtifact[] = names.map((name, index) => ({
			kind: name.endsWith(".html") ? "html" : "file",
			name,
			path: name,
			inlineUrl: name.endsWith(".html") ? `http://ao-inline-artifact.sess-1.localhost/${name}` : undefined,
			rawUrl: name === "no-url.mp4" ? undefined : `http://127.0.0.1:3002/${name}?raw=true`,
			size: 20,
			updatedAt: `2026-09-23T00:0${9 - index}:00Z`,
		}));
		vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response("<h1>Page</h1>")));
		const { container, rerender, unmount } = renderView(<SessionArtifactsView active session={session(files)} />);

		await vi.waitFor(() => expect(container.querySelectorAll("iframe")).toHaveLength(1));
		expect(screen.getAllByRole("listitem")).toHaveLength(6);
		expect([...container.querySelectorAll("video")].map((video) => new URL(video.src).pathname)).toEqual(["/clip-0.mp4", "/clip-1.webm", "/clip-2.mov"]);

		rerender(<SessionArtifactsView active={false} session={session(files)} />);
		expect(container.querySelector("video")).toBeNull();
		unmount();
		vi.restoreAllMocks();
	});

	it("caps the sidebar gallery at four live HTML previews", async () => {
		const pages: SessionArtifact[] = Array.from({ length: 6 }, (_, index) => ({
			kind: "html",
			name: `page-${index}.html`,
			path: `page-${index}.html`,
			inlineUrl: `http://ao-inline-artifact.sess-1.localhost/page-${index}.html`,
			rawUrl: `http://127.0.0.1:3002/page-${index}.html?raw=true`,
			size: 20,
			updatedAt: "2026-09-23T00:00:00Z",
		}));
		const fetch = vi.fn().mockImplementation(async () => new Response("<h1>Preview</h1>"));
		vi.stubGlobal("fetch", fetch);
		const { container } = renderView(<SessionArtifactsView session={session(pages)} />);

		await vi.waitFor(() => expect(container.querySelectorAll("iframe")).toHaveLength(4));
		expect(screen.getAllByRole("listitem")).toHaveLength(6);
		expect(screen.getAllByTitle("No preview available")).toHaveLength(2);
		expect(fetch).toHaveBeenCalledTimes(4);
	});

	it("shows an empty state when the session has no artifacts", () => {
		renderView(<SessionArtifactsView session={session([])} />);

		expect(screen.getByText("No artifacts in this session yet.")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^Open in (?!session)/ })).not.toBeInTheDocument();
	});

	it("opens the artifact folder in the file manager and the terminal", async () => {
		const openArtifacts = vi.spyOn(aoBridge.editorHandoff, "openArtifacts");
		renderView(<SessionArtifactsView session={session()} />);

		const [fileManager, terminal] = screen.getAllByRole("button", { name: /^Open in (?!session)/ });
		await userEvent.click(fileManager);
		await userEvent.click(terminal);

		expect(openArtifacts).toHaveBeenNthCalledWith(1, { sessionId: "sess-1", targetId: "file-manager" });
		expect(openArtifacts).toHaveBeenNthCalledWith(2, { sessionId: "sess-1", targetId: "terminal" });
		openArtifacts.mockRestore();
	});

	it("shows why the artifact folder could not open", async () => {
		const openArtifacts = vi.spyOn(aoBridge.editorHandoff, "openArtifacts").mockRejectedValue(
			new Error("Error invoking remote method 'editorHandoff:openArtifacts': Error: This session has no artifacts folder yet."),
		);
		renderView(<SessionArtifactsView session={session()} />);

		await userEvent.click(screen.getAllByRole("button", { name: /^Open in (?!session)/ })[0]);

		expect(await screen.findByRole("alert")).toHaveTextContent("This session has no artifacts folder yet.");
		openArtifacts.mockRestore();
	});

	it("clears a failed open after a few seconds", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const openArtifacts = vi.spyOn(aoBridge.editorHandoff, "openArtifacts").mockRejectedValue(new Error("Could not open Terminal."));
		try {
			renderView(<SessionArtifactsView request={{ key: 1, path: "notes.md" }} session={session()} />);

			await userEvent.click(screen.getByRole("button", { name: "notes.md" }));
			await userEvent.click(screen.getByRole("menuitem", { name: "Show in Terminal" }));
			expect(await screen.findByRole("alert")).toHaveTextContent("Could not open Terminal.");

			await act(() => vi.advanceTimersByTimeAsync(5_000));
			expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		} finally {
			openArtifacts.mockRestore();
			vi.useRealTimers();
		}
	});

	it("hides the folder actions for a session on a remote host", () => {
		renderView(<SessionArtifactsView hostId="remote-1" session={session()} />);

		expect(screen.queryByRole("button", { name: /^Open in (?!session)/ })).not.toBeInTheDocument();
	});

	it("renders a remote host's HTML page in the viewer, framed from its proxy URL, never from an inline origin", async () => {
		const proxied = "http://ao-preview-abc123.localhost:4100/report.html?raw=true";
		const page: SessionArtifact = { kind: "html", name: "report.html", path: "report.html", rawUrl: proxied, size: 20, updatedAt: "2026-09-23T00:00:00Z", registered: true };
		renderView(<SessionArtifactsView hostId="remote-1" session={session([page])} />);
		await userEvent.click(screen.getByRole("button", { name: /^report\.html/ }));
		const frame = await screen.findByTestId("host-frame");
		expect(frame).toHaveAttribute("data-source", "host");
		expect(frame).toHaveTextContent(proxied);
		expect(screen.getByTestId("artifact-view").parentElement).toHaveClass("hidden");
		await userEvent.click(screen.getByRole("button", { name: "report.html" }));
		expect(screen.getByRole("menuitemradio", { name: "Rich preview" })).toHaveAttribute("aria-checked", "true");
		await userEvent.click(screen.getByRole("menuitemradio", { name: "View source" }));
		expect(screen.queryByTestId("host-frame")).toBeNull();
	});

	it("opens HTML in the artifact viewer and can switch to its source", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^report\.html/ }));
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		expect(document.querySelector("iframe")).toHaveAttribute("src", "http://ao-inline-artifact.sess-1.localhost/report.html");
		expect(document.querySelector("iframe")).toHaveAttribute("sandbox", "allow-scripts allow-same-origin");
		expect(screen.getByTestId("artifact-view").parentElement).toHaveClass("hidden");
		// Page and source are a single choice in the file's name menu.
		await userEvent.click(screen.getByRole("button", { name: "report.html" }));
		expect(screen.getByRole("menuitemradio", { name: "Rich preview" })).toHaveAttribute("aria-checked", "true");
		await userEvent.click(screen.getByRole("menuitemradio", { name: "View source" }));
		expect(screen.getByTestId("artifact-view").parentElement).not.toHaveClass("hidden");
		expect(document.querySelector("iframe")).toBeNull();
		await userEvent.click(screen.getByRole("button", { name: "report.html" }));
		await userEvent.click(screen.getByRole("menuitemradio", { name: "Rich preview" }));
		expect(document.querySelector("iframe")).not.toBeNull();
		// The header keeps only Share and full screen beside the menu.
		expect(screen.queryByRole("button", { name: "View source" })).not.toBeInTheDocument();
	});

	it("scopes Find to the viewer body, so its floating bar stays below the header", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^report\.html/ }));
		const scope = document.querySelector<HTMLElement>("[data-artifact-find-scope]")!;
		expect(scope).not.toBeNull();
		expect(scope).toContainElement(document.querySelector("iframe"));
		expect(scope).not.toContainElement(screen.getByRole("button", { name: "report.html" }));
	});

	it("offers feedback on a local HTML artifact shown as its page", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^report\.html/ }));
		await userEvent.click(screen.getByRole("button", { name: "report.html" }));
		await userEvent.click(screen.getByRole("menuitem", { name: "Add feedback" }));

		expect(screen.getByRole("textbox")).toBeInTheDocument();
		expect(document.querySelector("iframe")).not.toBeNull();
	});

	it("opens requested feedback over a local HTML artifact's page, not its hidden source", async () => {
		renderView(<SessionArtifactsView request={{ feedback: true, key: 4, path: "report.html" }} session={session()} />);

		expect(await screen.findByRole("textbox")).toBeInTheDocument();
		expect(screen.getByTestId("artifact-view")).toHaveAttribute("data-feedback-key", "");
	});

	it("opens an HTML artifact in the session Browser from its menu", async () => {
		const openInBrowser = vi.fn();
		renderView(<AppBrowserLinkContext.Provider value={openInBrowser}><SessionArtifactsView session={session()} /></AppBrowserLinkContext.Provider>);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		await userEvent.click(screen.getByRole("button", { name: "notes.md" }));
		expect(screen.queryByRole("menuitem", { name: "Open in Orchestrator Browser" })).not.toBeInTheDocument();
		await userEvent.keyboard("{Escape}");
		await userEvent.click(screen.getByRole("button", { name: "Back to artifacts" }));
		await userEvent.click(screen.getByRole("button", { name: /^report\.html/ }));
		expect(screen.queryByRole("button", { name: "Open in Orchestrator Browser" })).not.toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "report.html" }));
		await userEvent.click(screen.getByRole("menuitem", { name: "Open in Orchestrator Browser" }));
		expect(openInBrowser).toHaveBeenCalledExactlyOnceWith("http://artifact.localhost/report.html");
	});

	it("opens a page in the default browser from the file's menu", async () => {
		const openExternal = vi.spyOn(aoBridge.editorHandoff, "openArtifactInBrowser");
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		// A Markdown file is not one a browser renders.
		await userEvent.click(screen.getByRole("button", { name: "notes.md" }));
		expect(screen.queryByRole("menuitem", { name: "Open in browser" })).not.toBeInTheDocument();
		await userEvent.keyboard("{Escape}");
		await userEvent.click(screen.getByRole("button", { name: "Back to artifacts" }));
		await userEvent.click(screen.getByRole("button", { name: /^report\.html/ }));
		// The file's actions stay in its menu, not the header.
		expect(screen.queryByRole("button", { name: "Open in browser" })).not.toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "report.html" }));
		await userEvent.click(screen.getByRole("menuitem", { name: "Open in browser" }));
		expect(openExternal).toHaveBeenCalledExactlyOnceWith({ sessionId: "sess-1", path: "report.html" });
		openExternal.mockRestore();
	});

	it("shows why the artifact could not open in the browser", async () => {
		const openExternal = vi.spyOn(aoBridge.editorHandoff, "openArtifactInBrowser").mockRejectedValue(new Error("This file does not open in a browser."));
		renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: "report.html" }));
		await userEvent.click(screen.getByRole("menuitem", { name: "Open in browser" }));
		expect(await screen.findByRole("alert")).toHaveTextContent("This file does not open in a browser.");
		openExternal.mockRestore();
	});

	it("zooms an HTML page from the toolbar and its shortcuts, and resets to fit", async () => {
		renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
		const reset = screen.getByRole("button", { name: "Reset zoom" });
		const zoomOut = screen.getByRole("button", { name: "Zoom out" });
		expect(reset).toHaveTextContent("100%");
		expect(zoomOut).toBeDisabled();
		await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
		expect(reset).toHaveTextContent("110%");
		expect(zoomOut).toBeEnabled();
		await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
		expect(reset).toHaveTextContent("125%");
		await userEvent.click(zoomOut);
		expect(reset).toHaveTextContent("110%");
		await userEvent.click(reset);
		expect(reset).toHaveTextContent("100%");
		expect(zoomOut).toBeDisabled();
		act(() => { screen.getByRole("button", { name: "Zoom in" }).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...primaryModifier(), key: "=" })); });
		expect(reset).toHaveTextContent("110%");
	});

	it("fades the zoom controls out when idle and brings them back on a zoom", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
			const toolbar = screen.getByRole("group", { name: "Zoom" });
			expect(toolbar).toHaveAttribute("data-state", "visible");
			await act(() => vi.advanceTimersByTimeAsync(1_500));
			expect(toolbar).toHaveAttribute("data-state", "hidden");
			act(() => { toolbar.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...primaryModifier(), key: "=" })); });
			expect(toolbar).toHaveAttribute("data-state", "visible");
			expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("110%");
		} finally {
			vi.useRealTimers();
		}
	});

	it("brings the zoom controls back when the pointer nears the bottom of a framed page", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
			const toolbar = screen.getByRole("group", { name: "Zoom" });
			await act(() => vi.advanceTimersByTimeAsync(1_500));
			expect(toolbar).toHaveAttribute("data-state", "hidden");
			// Pointer moves inside the cross-origin page reach the viewer only through its bridge.
			const frame = document.querySelector("iframe")!;
			act(() => {
				window.dispatchEvent(new MessageEvent("message", { source: frame.contentWindow, data: { jsonrpc: "2.0", method: "ao/zoom", params: { reveal: true } } }));
			});
			expect(toolbar).toHaveAttribute("data-state", "visible");
		} finally {
			vi.useRealTimers();
		}
	});

	it("brings the faded zoom controls back when the pointer reaches them, over any page", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
			const toolbar = screen.getByRole("group", { name: "Zoom" });
			await act(() => vi.advanceTimersByTimeAsync(1_500));
			expect(toolbar).toHaveAttribute("data-state", "hidden");
			// Hidden, it still takes the pointer, so it can be found over a cloud page too.
			expect(toolbar).not.toHaveClass("pointer-events-none");
			fireEvent.pointerEnter(toolbar);
			expect(toolbar).toHaveAttribute("data-state", "visible");
		} finally {
			vi.useRealTimers();
		}
	});

	it("takes zoom shortcuts the desktop app claims while the viewer is under the pointer", () => {
		let shortcut: ((action: "in" | "out" | "reset") => void) | undefined;
		const onShortcut = vi.spyOn(aoBridge.artifactZoom, "onShortcut").mockImplementation((listener) => {
			shortcut = listener;
			return () => undefined;
		});
		const setEngaged = vi.spyOn(aoBridge.artifactZoom, "setEngaged");
		renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
		const frame = screen.getByRole("button", { name: "Back to artifacts" }).closest<HTMLElement>("[tabindex='-1']")!;
		fireEvent.pointerEnter(frame);
		expect(setEngaged).toHaveBeenLastCalledWith(true);
		act(() => shortcut?.("in"));
		expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("110%");
		fireEvent.pointerLeave(frame);
		expect(setEngaged).toHaveBeenLastCalledWith(false);
		onShortcut.mockRestore();
		setEngaged.mockRestore();
	});

	it("shows no zoom controls when the open file cannot zoom", async () => {
		renderView(<SessionArtifactsView request={{ key: 1, path: "notes.md" }} session={session()} />);
		expect(screen.queryByRole("button", { name: "Reset zoom" })).not.toBeInTheDocument();
	});

	it("never frames an HTML artifact from the daemon's own origin", () => {
		const html: SessionArtifact = { kind: "html", name: "report.html", path: "report.html", inlineUrl: "http://127.0.0.1:3002/report.html", size: 20, updatedAt: "2026-09-23T00:00:00Z" };
		renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session([html])} />);
		expect(document.querySelector("iframe")).toBeNull();
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:report.html");
	});

	it("opens a file artifact in the viewer and returns to the list", async () => {
		renderView(<SessionArtifactsView session={session()} />);

		await userEvent.click(screen.getByRole("button", { name: /^plan\.md/ }));
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:reports/plan.md");

		await userEvent.click(screen.getByRole("button", { name: "Back to artifacts" }));
		expect(screen.queryByTestId("artifact-view")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^notes\.md/ })).toBeInTheDocument();
	});

	it("says a requested file is not listed yet, and opens it once the session lists it", () => {
		// A chat link to a file the agent just wrote opens Artifacts before the
		// session's list has it.
		const request = { key: 1, path: "notes/fresh.md" };
		const view = renderView(<SessionArtifactsView request={request} session={session()} />);
		expect(screen.getByText("notes/fresh.md isn't in this session's artifacts yet. It opens here once the session lists it.")).toBeInTheDocument();
		expect(screen.queryByTestId("artifact-view")).not.toBeInTheDocument();
		// The pending view must listen for the daemon's ready/change events so the
		// workspace query can discover a file written before this tab opened.
		expect(artifactFileChangesMock).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sess-1" }), true);

		view.rerender(<SessionArtifactsView request={request} session={session([...artifacts, { kind: "markdown", name: "fresh.md", path: "notes/fresh.md", size: 5, updatedAt: "2026-09-24T00:00:00Z" }])} />);
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes/fresh.md");
		expect(artifactFileChangesMock).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sess-1" }), true);
	});

	it("stops following an absent file on Back and follows it again on a new request", async () => {
		const view = renderView(<SessionArtifactsView request={{ key: 1, path: "missing.html" }} session={session()} />);
		expect(screen.getByText(/missing\.html isn't in this session's artifacts yet/)).toBeInTheDocument();
		expect(artifactFileChangesMock).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sess-1" }), true);

		await userEvent.click(screen.getByRole("button", { name: "Back to artifacts" }));
		expect(screen.queryByText(/isn't in this session's artifacts yet/)).not.toBeInTheDocument();
		expect(artifactFileChangesMock).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sess-1" }), false);

		view.rerender(<SessionArtifactsView request={{ key: 2, path: "missing.html" }} session={session()} />);
		expect(screen.getByText(/missing\.html isn't in this session's artifacts yet/)).toBeInTheDocument();
		expect(artifactFileChangesMock).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sess-1" }), true);
	});

	it("opens a requested file listed under a new name, not the not-listed-yet note", () => {
		// A link written before the agent renamed the file names its old path.
		const request = { key: 1, path: "notes/draft.md" };
		const view = renderView(<SessionArtifactsView request={request} session={session()} />);
		expect(screen.getByText(/notes\/draft\.md isn't in this session's artifacts yet/)).toBeInTheDocument();

		view.rerender(<SessionArtifactsView request={request} session={session([...artifacts, { kind: "markdown", name: "final.md", path: "notes/final.md", size: 5, updatedAt: "2026-09-24T00:00:00Z", previousPaths: ["notes/draft.md"] }])} />);
		expect(screen.queryByText(/isn't in this session's artifacts yet/)).not.toBeInTheDocument();
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes/final.md");
	});

	it("returns to the gallery, not the not-listed-yet note, when the open file leaves the list", async () => {
		// Deleted from the viewer's menu, or by the agent: the file is gone, not on its way.
		const view = renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes.md");
		const remaining = artifacts.filter((artifact) => artifact.path !== "notes.md");
		view.rerender(<SessionArtifactsView session={session(remaining)} />);
		expect(screen.queryByText(/isn't in this session's artifacts yet/)).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^plan\.md/ })).toBeInTheDocument();

		// A requested file that was listed and then removed goes back to the gallery too.
		const request = { key: 1, path: "notes/fresh.md" };
		const fresh: SessionArtifact = { kind: "markdown", name: "fresh.md", path: "notes/fresh.md", size: 5, updatedAt: "2026-09-24T00:00:00Z" };
		view.rerender(<SessionArtifactsView request={request} session={session([...remaining, fresh])} />);
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes/fresh.md");
		view.rerender(<SessionArtifactsView request={request} session={session(remaining)} />);
		expect(screen.queryByText(/isn't in this session's artifacts yet/)).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^plan\.md/ })).toBeInTheDocument();
		expect(artifactFileChangesMock).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sess-1" }), false);
	});

	it("returns to the gallery from a requested file that is not listed", async () => {
		renderView(<SessionArtifactsView request={{ key: 1, path: "missing.md" }} session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: "Back to artifacts" }));
		expect(screen.queryByText(/isn't in this session's artifacts yet/)).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^notes\.md/ })).toBeInTheDocument();
	});

	it("opens a file card directly in the artifact viewer", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes.md");
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("edits a card in the artifact viewer without pin or open-in-session controls", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		expect(screen.queryByRole("button", { name: /^Pin artifact:/ })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^Open in session:/ })).not.toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Edit file: notes.md" }));
		expect(await screen.findByTestId("artifact-view")).toHaveTextContent("viewer:notes.md");
		await vi.waitFor(() => expect(screen.getByTestId("artifact-view")).toHaveAttribute("data-editing", "true"));
	});

	it("limits the card menu to showing the file in the file manager", async () => {
		const openArtifacts = vi.spyOn(aoBridge.editorHandoff, "openArtifacts");
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: "More actions: notes.md" }));
		const items = screen.getAllByRole("menuitem");
		expect(items).toHaveLength(1);
		expect(items[0]).toHaveTextContent(/^Show in /);
		await userEvent.click(items[0]);
		expect(openArtifacts).toHaveBeenCalledWith({ sessionId: "sess-1", targetId: "file-manager", path: "notes.md" });
		openArtifacts.mockRestore();
	});

	it("confirms a card deletion before removing the artifact", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: "Delete artifact: notes.md" }));
		expect(deleteArtifactMock).not.toHaveBeenCalled();
		const dialog = screen.getByRole("dialog");
		await userEvent.click(within(dialog).getByRole("button", { name: "Delete artifact" }));
		await vi.waitFor(() => expect(deleteArtifactMock).toHaveBeenCalledWith({ path: "notes.md", sessionId: "sess-1", hostId: undefined }));
	});

	it("offers a remote media file's history only when its host serves media versions", async () => {
		const image: SessionArtifact = { kind: "file", name: "chart.png", path: "chart.png", size: 30, updatedAt: "2026-09-20T00:00:00Z" };
		hostServesMediaVersionsMock.mockReturnValue(true);
		renderView(<SessionArtifactsView hostId="remote-1" request={{ key: 1, path: "chart.png" }} session={session([image])} />);
		await userEvent.click(screen.getByRole("button", { name: "chart.png" }));
		expect(await screen.findByRole("menuitem", { name: "Version history" })).toBeInTheDocument();
		expect(hostServesMediaVersionsMock).toHaveBeenCalledWith(expect.objectContaining({ enabled: true, hostId: "remote-1", path: "chart.png" }));
		hostServesMediaVersionsMock.mockReturnValue(false);
	});

	it("offers version history for text and local media files but not for another binary file", async () => {
		const image: SessionArtifact = { kind: "file", name: "chart.png", path: "chart.png", size: 30, updatedAt: "2026-09-20T00:00:00Z", registered: true };
		const archive: SessionArtifact = { kind: "file", name: "bundle.zip", path: "bundle.zip", size: 30, updatedAt: "2026-09-20T00:00:00Z", registered: true };
		renderView(<SessionArtifactsView session={session([...artifacts, image, archive])} />);

		await userEvent.click(screen.getByRole("button", { name: /^plan\.md/ }));
		expect(screen.queryByRole("button", { name: "Version history" })).not.toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: /^plan\.md/ }));
		expect(await screen.findByRole("menuitem", { name: "Version history" })).toBeInTheDocument();
		await userEvent.keyboard("{Escape}");

		await userEvent.click(screen.getByRole("button", { name: "Back to artifacts" }));
		await userEvent.click(screen.getByRole("button", { name: /^chart\.png/ }));
		await userEvent.click(screen.getByRole("button", { name: /^chart\.png/ }));
		expect(await screen.findByRole("menuitem", { name: "Version history" })).toBeInTheDocument();
		expect(screen.queryByRole("menuitem", { name: "Copy contents" })).not.toBeInTheDocument();
		await userEvent.keyboard("{Escape}");

		await userEvent.click(screen.getByRole("button", { name: "Back to artifacts" }));
		await userEvent.click(screen.getByRole("button", { name: /^bundle\.zip/ }));
		await userEvent.click(screen.getByRole("button", { name: /^bundle\.zip/ }));
		expect(screen.queryByRole("menuitem", { name: "Version history" })).not.toBeInTheDocument();
	});

	it("opens the artifact in full screen, keeping the same viewer, until Escape", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		const viewer = screen.getByTestId("artifact-view");

		await userEvent.click(screen.getByRole("button", { name: "Maximize" }));

		const overlay = screen.getByRole("dialog", { name: "notes.md" });
		expect(overlay.parentElement).toBe(document.body);
		expect(overlay).toHaveClass("inset-0");
		expect(within(overlay).getByTestId("artifact-view")).toBe(viewer);
		expect(overlay.contains(document.activeElement)).toBe(true);
		expect(within(overlay).getByRole("button", { name: "Return to panel" })).toBeInTheDocument();

		await userEvent.keyboard("{Escape}");

		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		expect(screen.getByTestId("artifact-view")).toBe(viewer);
		expect(screen.getByRole("button", { name: "Maximize" })).toBeInTheDocument();
	});

	it("brings a terminal session's chat box beside its artifacts, as it has none of its own", async () => {
		chatComposer.open = false;
		onTestFinished(() => { chatComposer.open = true; });
		const send = vi.fn(async () => ({ data: {}, error: undefined }));
		vi.spyOn(apiClient, "POST").mockImplementation(send as never);
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		const dock = within(screen.getByTestId("artifact-chat-dock"));
		await userEvent.type(dock.getByRole("textbox", { name: "Message the agent…" }), "Looks good{Enter}");
		await waitFor(() => expect(send).toHaveBeenCalledWith("/api/v1/sessions/{sessionId}/send", expect.objectContaining({ body: { message: "Looks good", userAuthored: true } })));
		// It is the session already: a send offers nowhere to go.
		await dock.findByText(/^Sent/);
		expect(dock.queryByRole("button", { name: "Open in session" })).not.toBeInTheDocument();
	});

	it("brings the session's chat box into full screen only, leaving it with Open in session after a send", async () => {
		const send = vi.fn(async () => ({ data: {}, error: undefined }));
		vi.spyOn(apiClient, "POST").mockImplementation(send as never);
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		expect(screen.queryByTestId("artifact-chat-dock")).not.toBeInTheDocument();

		await userEvent.click(screen.getByRole("button", { name: "Maximize" }));
		const overlay = within(screen.getByRole("dialog", { name: "notes.md" }));
		const dock = within(overlay.getByTestId("artifact-chat-dock"));
		await userEvent.type(dock.getByRole("textbox", { name: "Message the agent…" }), "Looks good{Enter}");
		await waitFor(() => expect(send).toHaveBeenCalledWith("/api/v1/sessions/{sessionId}/send", expect.objectContaining({ body: { message: "Looks good", userAuthored: true } })));
		// Comment boxes go inside full screen, and back to the window after it.
		expect(overlay.getByTestId("artifact-view")).toHaveAttribute("data-overlay", "frame");
		await userEvent.click(await dock.findByRole("button", { name: "Open in session" }));
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		expect(screen.getByTestId("artifact-view")).toHaveAttribute("data-overlay", "window");
		expect(screen.queryByTestId("artifact-chat-dock")).not.toBeInTheDocument();
	});

	it("leaves comment mode before full screen on Escape from full screen's toolbar", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		await userEvent.click(screen.getByRole("button", { name: "Maximize" }));
		const overlay = within(screen.getByRole("dialog", { name: "notes.md" }));
		await userEvent.click(overlay.getByRole("button", { name: "Comment on part of this file" }));
		expect(useArtifactCommentsStore.getState().pickingFor).not.toBeNull();
		try {
			await userEvent.keyboard("{Escape}");
			expect(useArtifactCommentsStore.getState().pickingFor).toBeNull();
			expect(screen.getByRole("dialog", { name: "notes.md" })).toBeInTheDocument();
			await userEvent.keyboard("{Escape}");
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		} finally {
			useArtifactCommentsStore.setState({ pickingFor: null, shown: null });
		}
	});

	it("leaves full screen on Escape pressed inside the framed page, which main reports", async () => {
		let escape: (() => void) | undefined;
		const onEscape = vi.spyOn(aoBridge.artifactEscape, "onEscape").mockImplementation((listener) => {
			escape = listener;
			return () => undefined;
		});
		const setArmed = vi.spyOn(aoBridge.artifactEscape, "setArmed");
		try {
			renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
			expect(setArmed).not.toHaveBeenCalled();
			await userEvent.click(screen.getByRole("button", { name: "Maximize" }));
			const overlay = screen.getByRole("dialog", { name: "report.html" });
			expect(setArmed).toHaveBeenLastCalledWith(true);

			// A click in the page leaves its cross-origin frame as this document's
			// activeElement, and its keys never reach this document.
			const page = overlay.querySelector("iframe")!;
			Object.defineProperty(document, "activeElement", { configurable: true, get: () => page });
			act(() => escape?.());

			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
			expect(screen.getByRole("button", { name: "Maximize" })).toBeInTheDocument();
			expect(setArmed).toHaveBeenLastCalledWith(false);
		} finally {
			delete (document as { activeElement?: Element | null }).activeElement;
			onEscape.mockRestore();
			setArmed.mockRestore();
		}
	});

	it("closes only a menu opened over the page while focus stayed in it, then leaves full screen", async () => {
		let escape: (() => void) | undefined;
		const onEscape = vi.spyOn(aoBridge.artifactEscape, "onEscape").mockImplementation((listener) => {
			escape = listener;
			return () => undefined;
		});
		try {
			renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
			await userEvent.click(screen.getByRole("button", { name: "Maximize" }));
			const overlay = screen.getByRole("dialog", { name: "report.html" });
			await userEvent.click(within(overlay).getByRole("button", { name: /^report\.html/ }));
			expect(await screen.findByRole("menu")).toBeInTheDocument();
			// Opening the menu with a click can leave focus in the page, so the
			// Escape reaches only main, which reports it.
			const page = overlay.querySelector("iframe")!;
			Object.defineProperty(document, "activeElement", { configurable: true, get: () => page });

			act(() => escape?.());
			await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
			expect(screen.getByRole("dialog", { name: "report.html" })).toBeInTheDocument();

			act(() => escape?.());
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		} finally {
			delete (document as { activeElement?: Element | null }).activeElement;
			onEscape.mockRestore();
		}
	});

	describe("Escape from inside the page with Find open", () => {
		let escape: (() => void) | undefined;
		beforeEach(() => {
			vi.spyOn(aoBridge.artifactEscape, "onEscape").mockImplementation((listener) => {
				escape = listener;
				return () => { if (escape === listener) escape = undefined; };
			});
			// jsdom lays nothing out; Find only takes a visible reader.
			vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
			// Find focuses its input a frame after opening; slow frames, as on a loaded CI
			// machine, must not let a later click race that focus.
			vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 60));
		});
		afterEach(() => {
			vi.unstubAllGlobals();
			delete (document as { activeElement?: Element | null }).activeElement;
			escape = undefined;
			vi.restoreAllMocks();
		});
		async function openFind(container: HTMLElement) {
			const page = container.querySelector("iframe")!;
			fireEvent.pointerDown(page);
			fireEvent.keyDown(document.body, { key: "f", ctrlKey: true });
			const input = await screen.findByRole("searchbox", { name: "Find in artifact" });
			// Let Find finish taking focus, or that late focus would close a menu opened next.
			await waitFor(() => expect(input).toHaveFocus());
			// Back in the page: its cross-origin frame is this document's activeElement, and its keys reach only main.
			Object.defineProperty(document, "activeElement", { configurable: true, get: () => page });
			return page;
		}
		it("closes Find first, then full screen", async () => {
			renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
			await userEvent.click(screen.getByRole("button", { name: "Maximize" }));
			await openFind(screen.getByRole("dialog", { name: "report.html" }));

			act(() => escape?.());
			expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
			expect(screen.getByRole("dialog", { name: "report.html" })).toBeInTheDocument();

			act(() => escape?.());
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		});
		it("closes only a menu opened over the page, then Find, then full screen", async () => {
			renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
			await userEvent.click(screen.getByRole("button", { name: "Maximize" }));
			const overlay = screen.getByRole("dialog", { name: "report.html" });
			const page = await openFind(overlay);
			delete (document as { activeElement?: Element | null }).activeElement;
			await userEvent.click(within(overlay).getByRole("button", { name: /^report\.html/ }));
			expect(await screen.findByRole("menu")).toBeInTheDocument();
			Object.defineProperty(document, "activeElement", { configurable: true, get: () => page });

			act(() => escape?.());
			await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
			expect(screen.getByRole("searchbox", { name: "Find in artifact" })).toBeInTheDocument();
			expect(screen.getByRole("dialog", { name: "report.html" })).toBeInTheDocument();

			act(() => escape?.());
			expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
			expect(screen.getByRole("dialog", { name: "report.html" })).toBeInTheDocument();
		});
		it("leaves an Escape typed in the page's own field to the page, keeping Find and full screen", async () => {
			renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
			await userEvent.click(screen.getByRole("button", { name: "Maximize" }));
			const page = await openFind(screen.getByRole("dialog", { name: "report.html" })) as HTMLIFrameElement;
			// The page reports that focus is in one of its own text fields.
			act(() => { window.dispatchEvent(new MessageEvent("message", { source: page.contentWindow, data: { jsonrpc: "2.0", method: "ao/find-focus", params: { editable: true } } })); });
			act(() => escape?.());
			expect(screen.getByRole("searchbox", { name: "Find in artifact" })).toBeInTheDocument();
			expect(screen.getByRole("dialog", { name: "report.html" })).toBeInTheDocument();

			// Back on the page's text, Escape closes Find again.
			act(() => { window.dispatchEvent(new MessageEvent("message", { source: page.contentWindow, data: { jsonrpc: "2.0", method: "ao/find-focus", params: { editable: false } } })); });
			act(() => escape?.());
			expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
			expect(screen.getByRole("dialog", { name: "report.html" })).toBeInTheDocument();
		});
		it("closes Find in the inline viewer, where Find alone arms main's forwarding", async () => {
			const setArmed = vi.spyOn(aoBridge.artifactEscape, "setArmed");
			renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
			await waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());
			expect(setArmed).not.toHaveBeenCalled();
			await openFind(document.body);
			expect(setArmed).toHaveBeenLastCalledWith(true);

			act(() => escape?.());
			expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
			expect(setArmed).toHaveBeenLastCalledWith(false);
		});
	});

	it("keeps full screen when Escape closes a menu open over the artifact", async () => {
		renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: "Maximize" }));
		const overlay = screen.getByRole("dialog", { name: "report.html" });
		await userEvent.click(within(overlay).getByRole("button", { name: /^report\.html/ }));
		expect(await screen.findByRole("menu")).toBeInTheDocument();

		await userEvent.keyboard("{Escape}");

		expect(screen.queryByRole("menu")).not.toBeInTheDocument();
		expect(screen.getByRole("dialog", { name: "report.html" })).toBeInTheDocument();
	});

	it("hides the back button in full screen and shows it again when returned to the panel", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		await userEvent.click(screen.getByRole("button", { name: "Maximize" }));

		const dialog = screen.getByRole("dialog", { name: "notes.md" });
		expect(within(dialog).queryByRole("button", { name: "Back to artifacts" })).not.toBeInTheDocument();

		await userEvent.click(within(dialog).getByRole("button", { name: "Return to panel" }));
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Back to artifacts" }));
		expect(screen.getByRole("list")).toBeInTheDocument();
	});

	it("keeps the live file's threads out of the bar while an older version shows", async () => {
		const { client } = renderView(<SessionArtifactsView request={{ key: 1, path: "reports/plan.md" }} session={session()} />);
		const key = ["session-artifact-versions", "", "sess-1", "reports/plan.md"];
		const versions = [2, 1].map(version => ({ version, source: "agent", harness: "codex", createdAt: new Date(version * 60000).toISOString(), size: 10, fileFingerprint: String(version) }));
		client.setQueryDefaults(key, { staleTime: Infinity });
		client.setQueryData(key, versions);
		client.setQueryData([...key, 1], { ...versions[1], content: "# Older revision" });
		expect(await screen.findByTestId("bar-probe")).toHaveAttribute("data-bar", "true");
		await userEvent.click(screen.getByRole("button", { name: "plan.md" }));
		await userEvent.click(screen.getByRole("menuitem", { name: "Version history" }));
		const history = await screen.findByRole("menu", { name: "Version history" });
		await userEvent.click(within(history).getAllByRole("menuitem")[1]!);
		await waitFor(() => expect(screen.getByTestId("bar-probe")).toHaveAttribute("data-bar", "false"));
	});

	it("leaves an older version for the live file when the file is asked for, as by a chat note on it", async () => {
		const { client, rerender } = renderView(<SessionArtifactsView request={{ key: 1, path: "reports/plan.md" }} session={session()} />);
		const key = ["session-artifact-versions", "", "sess-1", "reports/plan.md"];
		const versions = [2, 1].map(version => ({ version, source: "agent", harness: "codex", createdAt: new Date(version * 60000).toISOString(), size: 10, fileFingerprint: String(version) }));
		client.setQueryDefaults(key, { staleTime: Infinity });
		client.setQueryData(key, versions);
		client.setQueryData([...key, 1], { ...versions[1], content: "# Older revision" });
		await userEvent.click(await screen.findByRole("button", { name: "plan.md" }));
		await userEvent.click(screen.getByRole("menuitem", { name: "Version history" }));
		const history = await screen.findByRole("menu", { name: "Version history" });
		await userEvent.click(within(history).getAllByRole("menuitem")[1]!);
		await waitFor(() => expect(screen.getByTestId("bar-probe")).toHaveAttribute("data-bar", "false"));

		rerender(<SessionArtifactsView request={{ key: 2, path: "reports/plan.md" }} session={session()} />);
		await waitFor(() => expect(screen.getByTestId("bar-probe")).toHaveAttribute("data-bar", "true"));
	});

	it("keeps full screen open and interactive when interacting with a portaled artifact comment composer", async () => {
		renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		await userEvent.click(screen.getByRole("button", { name: "Maximize" }));

		const dialog = screen.getByRole("dialog", { name: "notes.md" });
		await new Promise((resolve) => setTimeout(resolve, 0));

		const composerHost = document.createElement("div");
		composerHost.setAttribute("data-artifact-comment-ui", "");
		const textarea = document.createElement("textarea");
		composerHost.append(textarea);
		document.body.append(composerHost);
		try {
			fireEvent.pointerDown(textarea);
			textarea.focus();
			expect(textarea).toHaveFocus();
			expect(dialog).toBeInTheDocument();

			fireEvent.keyDown(textarea, { key: "Escape", bubbles: true });
			expect(screen.getByRole("dialog", { name: "notes.md" })).toBeInTheDocument();
		} finally {
			composerHost.remove();
		}
	});

	it("identifies the latest version in both the menu and confirmation when viewing an older revision", async () => {
		const { client } = renderView(<SessionArtifactsView request={{ key: 1, path: "reports/plan.md" }} session={session()} />);
		const key = ["session-artifact-versions", "", "sess-1", "reports/plan.md"];
		const versions = [2, 1].map(version => ({ version, source: "agent", harness: "codex", createdAt: new Date(version * 60000).toISOString(), size: 10, fileFingerprint: String(version) }));
		client.setQueryDefaults(key, { staleTime: Infinity });
		client.setQueryData(key, versions);
		client.setQueryData([...key, 1], { ...versions[1], content: "# Older revision" });
		const filename = screen.getByRole("button", { name: "plan.md" });
		await userEvent.click(filename);
		await userEvent.click(screen.getByRole("menuitem", { name: "Version history" }));
		const history = await screen.findByRole("menu", { name: "Version history" });
		await userEvent.click(within(history).getAllByRole("menuitem")[1]!);
		await userEvent.click(filename);
		const label = "Add latest version to GitHub issue";
		await userEvent.click(screen.getByRole("menuitem", { name: label }));
		expect(screen.getByRole("dialog", { name: label })).toBeVisible();
	});

	it("returns keyboard focus to the filename after closing the GitHub issue dialog", async () => {
		renderView(<SessionArtifactsView request={{ key: 1, path: "reports/plan.md" }} session={session()} />);
		const filename = screen.getByRole("button", { name: "plan.md" });
		await userEvent.click(filename);
		await userEvent.click(screen.getByRole("menuitem", { name: "Add to GitHub issue" }));
		expect(screen.getByRole("dialog", { name: "Add to GitHub issue" })).toBeVisible();
		await userEvent.keyboard("{Escape}");
		await vi.waitFor(() => expect(filename).toHaveFocus());
	});

	it("names the open artifact once, as a menu that reveals it in the file manager and the terminal", async () => {
		const openArtifacts = vi.spyOn(aoBridge.editorHandoff, "openArtifacts");
		renderView(<SessionArtifactsView request={{ key: 1, path: "reports/plan.md" }} session={session()} />);

		expect(screen.getByRole("button", { name: "Back to artifacts" })).toBeInTheDocument();
		expect(screen.getAllByText("plan.md")).toHaveLength(1);
		await userEvent.click(screen.getByRole("button", { name: "plan.md" }));
		const items = screen.getAllByRole("menuitem").map((item) => item.textContent);
		expect(items).toEqual(["Version history", "Add to GitHub issue", expect.stringMatching(/^Show in /), expect.stringMatching(/^Show in /), "Copy as Markdown", "Delete artifact"]);
		await userEvent.click(screen.getByRole("menuitem", { name: /^Show in (?!Terminal)/ }));
		await userEvent.click(screen.getByRole("button", { name: "plan.md" }));
		await userEvent.click(screen.getByRole("menuitem", { name: "Show in Terminal" }));

		expect(openArtifacts).toHaveBeenNthCalledWith(1, { sessionId: "sess-1", targetId: "file-manager", path: "reports/plan.md" });
		expect(openArtifacts).toHaveBeenNthCalledWith(2, { sessionId: "sess-1", targetId: "terminal", path: "reports/plan.md" });
		openArtifacts.mockRestore();
	});

	it("tells the open file whether the view is showing, so a video pauses when the inspector closes", async () => {
		const video: SessionArtifact = { kind: "file", name: "clip.mp4", path: "clip.mp4", size: 2, updatedAt: "2026-09-24T00:00:00Z" };
		const view = renderView(<SessionArtifactsView active request={{ key: 1, path: "clip.mp4" }} session={session([video])} />);
		expect(await screen.findByTestId("artifact-view")).toHaveAttribute("data-active", "true");

		view.rerender(<SessionArtifactsView active={false} request={{ key: 1, path: "clip.mp4" }} session={session([video])} />);

		expect(screen.getByTestId("artifact-view")).toHaveAttribute("data-active", "false");
	});

	it("copies a markdown artifact as Markdown", async () => {
		const writeText = vi.spyOn(aoBridge.clipboard, "writeText").mockResolvedValue(undefined);
		renderView(<SessionArtifactsView request={{ key: 1, path: "notes.md" }} session={session()} />);

		await userEvent.click(screen.getByRole("button", { name: "notes.md" }));
		await userEvent.click(screen.getByRole("menuitem", { name: "Copy as Markdown" }));

		await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("contents of notes.md"));
		writeText.mockRestore();
	});

	it("copies other artifact contents on a remote host without local reveal actions", async () => {
		const writeText = vi.spyOn(aoBridge.clipboard, "writeText").mockResolvedValue(undefined);
		const other: SessionArtifact = { kind: "file", name: "data.json", path: "data.json", size: 2, updatedAt: "2026-09-24T00:00:00Z" };
		renderView(<SessionArtifactsView hostId="remote-1" request={{ key: 1, path: "data.json" }} session={session([other])} />);

		await userEvent.click(screen.getByRole("button", { name: "data.json" }));
		expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Version history", "Copy contents", "Delete artifact"]);
		await userEvent.click(screen.getByRole("menuitem", { name: "Copy contents" }));

		await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("contents of data.json"));
		writeText.mockRestore();
	});

	it("deletes the open artifact after confirming", async () => {
		renderView(<SessionArtifactsView request={{ key: 1, path: "reports/plan.md" }} session={session()} />);

		await userEvent.click(screen.getByRole("button", { name: "plan.md" }));
		await userEvent.click(screen.getByRole("menuitem", { name: "Delete artifact" }));
		const dialog = await screen.findByRole("dialog");
		expect(dialog).toHaveTextContent("This permanently deletes plan.md");
		expect(deleteArtifactMock).not.toHaveBeenCalled();
		await userEvent.click(within(dialog).getByRole("button", { name: "Delete artifact" }));

		await vi.waitFor(() => expect(deleteArtifactMock).toHaveBeenCalledWith({ path: "reports/plan.md", sessionId: "sess-1", hostId: undefined }));
		await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
	});

	it("keeps the confirm open with the reason when the delete fails", async () => {
		deleteArtifactMock.mockRejectedValue(new Error("artifact file not found"));
		renderView(<SessionArtifactsView request={{ key: 1, path: "notes.md" }} session={session()} />);

		await userEvent.click(screen.getByRole("button", { name: "notes.md" }));
		await userEvent.click(screen.getByRole("menuitem", { name: "Delete artifact" }));
		const dialog = await screen.findByRole("dialog");
		await userEvent.click(within(dialog).getByRole("button", { name: "Delete artifact" }));

		expect(await within(dialog).findByText("artifact file not found")).toBeInTheDocument();
	});

	it("opens a requested artifact and passes its feedback request through", () => {
		renderView(<SessionArtifactsView request={{ feedback: true, key: 7, path: "notes.md" }} session={session()} />);

		const viewer = screen.getByTestId("artifact-view");
		expect(viewer).toHaveTextContent("viewer:notes.md");
		expect(viewer).toHaveAttribute("data-feedback-key", "7");
	});
});

/** Every element the DOM gained while `run` ran, kept even if later removed: catches a list shown for a frame. */
function addedDuring(run: () => void): Element[] {
	const added: Element[] = [];
	const collect = (records: MutationRecord[]) => {
		for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) added.push(node);
	};
	const observer = new MutationObserver(collect);
	observer.observe(document.body, { childList: true, subtree: true });
	try {
		run();
	} finally {
		collect(observer.takeRecords());
		observer.disconnect();
	}
	return added;
}

const showedList = (added: Element[]) => added.some((node) => node.matches("ul[data-artifact-scroll]") || node.querySelector("ul[data-artifact-scroll]") !== null);

/** jsdom does not scroll: give elements a scroll position that sticks, for the scroll memory tests. */
function stickyScroll() {
	const positions = new WeakMap<Element, { top: number; left: number }>();
	const at = (element: Element) => positions.get(element) ?? { top: 0, left: 0 };
	Object.defineProperties(HTMLElement.prototype, {
		scrollTop: { configurable: true, get() { return at(this).top; }, set(value: number) { positions.set(this, { ...at(this), top: value }); } },
		scrollLeft: { configurable: true, get() { return at(this).left; }, set(value: number) { positions.set(this, { ...at(this), left: value }); } },
	});
	return () => {
		delete (HTMLElement.prototype as { scrollTop?: number }).scrollTop;
		delete (HTMLElement.prototype as { scrollLeft?: number }).scrollLeft;
	};
}

describe("SessionArtifactsView comes back as it was left", () => {
	const otherSession = (): WorkspaceSession => ({ id: "sess-2", artifactFiles: artifacts } as WorkspaceSession);

	it("shows the file opened from the gallery again on return, with no list in between", async () => {
		const first = renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes.md");
		first.unmount();

		const added = addedDuring(() => { renderView(<SessionArtifactsView session={session()} />); });
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes.md");
		expect(showedList(added)).toBe(false);
	});

	it("keeps each session's own open file across switches", async () => {
		// The inspector keys the view per session, as a switch does.
		const view = renderView(<SessionArtifactsView key="sess-1" session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		view.rerender(<SessionArtifactsView key="sess-2" session={otherSession()} />);
		expect(screen.queryByTestId("artifact-view")).not.toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: /^plan\.md/ }));
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:reports/plan.md");

		view.rerender(<SessionArtifactsView key="sess-1" session={session()} />);
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes.md");
		view.rerender(<SessionArtifactsView key="sess-2" session={otherSession()} />);
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:reports/plan.md");
	});

	it("comes back to the list when the list was showing, without acting on an open request again", async () => {
		const request = { key: 1, path: "notes.md" };
		const first = renderView(<SessionArtifactsView request={request} session={session()} />);
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes.md");
		await userEvent.click(screen.getByRole("button", { name: "Back to artifacts" }));
		first.unmount();

		renderView(<SessionArtifactsView request={request} session={session()} />);
		expect(screen.queryByTestId("artifact-view")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^notes\.md/ })).toBeInTheDocument();
	});

	it("opens a file asked for while the view was away instead of the one left open", async () => {
		const first = renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		first.unmount();

		renderView(<SessionArtifactsView request={{ key: 7, path: "reports/plan.md" }} session={session()} />);
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:reports/plan.md");
	});

	it("follows a file renamed while the view was away", async () => {
		const first = renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		first.unmount();

		const renamed = artifacts.map((artifact) => artifact.path === "notes.md" ? { ...artifact, name: "minutes.md", path: "docs/minutes.md", previousPaths: ["notes.md"] } : artifact);
		renderView(<SessionArtifactsView session={session(renamed)} />);
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:docs/minutes.md");
		expect(screen.getByRole("button", { name: "minutes.md" })).toBeInTheDocument();
	});

	it("shows the list when the file left open was deleted meanwhile, and stays there if it comes back", async () => {
		const first = renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		first.unmount();

		const remaining = artifacts.filter((artifact) => artifact.path !== "notes.md");
		const view = renderView(<SessionArtifactsView session={session(remaining)} />);
		expect(screen.queryByTestId("artifact-view")).not.toBeInTheDocument();
		expect(screen.queryByText(/isn't in this session's artifacts yet/)).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^plan\.md/ })).toBeInTheDocument();
		view.rerender(<SessionArtifactsView session={session()} />);
		expect(screen.queryByTestId("artifact-view")).not.toBeInTheDocument();
	});

	it("lets go of a file left open once a still-loading list comes in without it", async () => {
		const first = renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		first.unmount();

		const remaining = artifacts.filter((artifact) => artifact.path !== "notes.md");
		const loading = (files: SessionArtifact[], pending: boolean) => ({ ...session(files), artifactFilesPending: pending } as WorkspaceSession);
		const view = renderView(<SessionArtifactsView session={loading([], true)} />);
		expect(screen.queryByTestId("artifact-view")).not.toBeInTheDocument();
		view.rerender(<SessionArtifactsView session={loading(remaining, false)} />);
		expect(screen.queryByTestId("artifact-view")).not.toBeInTheDocument();
		// Gone when the list came in: a file by that name later is not reopened.
		view.rerender(<SessionArtifactsView session={loading(artifacts, false)} />);
		expect(screen.queryByTestId("artifact-view")).not.toBeInTheDocument();
	});

	it("keeps a request that arrives as a still-loading list comes in without the file left open", async () => {
		const first = renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		first.unmount();

		const remaining = artifacts.filter((artifact) => artifact.path !== "notes.md");
		const view = renderView(<SessionArtifactsView session={{ ...session([]), artifactFilesPending: true } as WorkspaceSession} />);
		view.rerender(<SessionArtifactsView request={{ key: 7, path: "reports/plan.md" }} session={session(remaining)} />);
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:reports/plan.md");
	});

	it("opens a file left open once a still-loading list lists it", async () => {
		const first = renderView(<SessionArtifactsView session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
		first.unmount();

		const view = renderView(<SessionArtifactsView session={{ ...session([]), artifactFilesPending: true } as WorkspaceSession} />);
		expect(screen.queryByTestId("artifact-view")).not.toBeInTheDocument();
		view.rerender(<SessionArtifactsView session={session()} />);
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:notes.md");
	});

	it("brings back a page's zoom, and its source when the source was showing", async () => {
		const first = renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
		await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
		await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
		expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("125%");
		first.unmount();
		expect(useUiStore.getState().inspectorSessions["sess-1"]?.artifactsView).toEqual({ path: "report.html", zoom: 1.25, requestKey: 1 });

		const second = renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
		expect(document.querySelector('iframe[title="report.html"]')).not.toBeNull();
		expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("125%");
		second.unmount();

		act(() => useUiStore.getState().setArtifactsView("sess-1", { path: "report.html", htmlSource: true, requestKey: 1 }));
		renderView(<SessionArtifactsView request={{ key: 1, path: "report.html" }} session={session()} />);
		expect(screen.getByTestId("artifact-view")).toHaveTextContent("viewer:report.html");
		expect(document.querySelector('iframe[title="report.html"]')).toBeNull();
	});

	it("scrolls the open file, and the list, back to where they were left", async () => {
		const restoreScroll = stickyScroll();
		try {
			const first = renderView(<SessionArtifactsView session={session()} />);
			const list = screen.getByRole("list");
			list.scrollTop = 180;
			fireEvent.scroll(list);
			first.unmount();
			expect(useUiStore.getState().inspectorSessions["sess-1"]?.artifactsView?.scroll).toEqual({ x: 0, y: 180 });

			const second = renderView(<SessionArtifactsView session={session()} />);
			expect(screen.getByRole("list").scrollTop).toBe(180);
			await userEvent.click(screen.getByRole("button", { name: /^notes\.md/ }));
			const scroller = screen.getByTestId("artifact-view");
			// A file opens at its top, not at the list's scroll.
			expect(scroller.scrollTop).toBe(0);
			scroller.scrollTop = 240;
			fireEvent.scroll(scroller);
			second.unmount();

			renderView(<SessionArtifactsView session={session()} />);
			expect(screen.getByTestId("artifact-view").scrollTop).toBe(240);
		} finally {
			restoreScroll();
		}
	});
});

describe("initialArtifactsView", () => {
	it("keeps a file left open while the session's list is still loading", () => {
		expect(initialArtifactsView({ path: "notes.md", zoom: 2 }, null, [], true)).toMatchObject({ path: "notes.md", zoom: 2 });
		const fallback = initialArtifactsView({ path: "notes.md", zoom: 2 }, null, [], false);
		expect(fallback.path).toBeNull();
		expect(fallback.zoom).toBeUndefined();
	});

	it("keeps waiting for a requested file the list did not have yet", () => {
		expect(initialArtifactsView({ path: "fresh.md", awaited: true, requestKey: 3 }, { key: 3, path: "fresh.md" }, artifacts, false))
			.toMatchObject({ path: "fresh.md", awaited: true });
	});

	it("drops a saved version for a renamed file, which belongs to the old path", () => {
		const renamed = [{ ...artifacts[0], path: "docs/notes.md", previousPaths: ["notes.md"] }];
		expect(initialArtifactsView({ path: "notes.md", previewVersion: 4 }, null, renamed, false)).toMatchObject({ path: "docs/notes.md", previewVersion: null });
	});
});
