import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtifactRow } from "../lib/artifacts";
import { ArtifactThumbnail } from "./ArtifactThumbnail";

const mocks = vi.hoisted(() => ({
	access: vi.fn(),
	fetch: vi.fn(),
	ready: true,
}));
vi.mock("./PdfPreview", () => ({
	PdfPreview: ({ onError, src }: { onError: () => void; src: string }) => <button data-src={src} data-testid="pdf-thumbnail" onClick={onError} type="button" />,
}));
const VERSION = "2026-10-28T10:00:00Z";

function renderThumbnails(rows: ArtifactRow[]) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const wrap = (current: ArtifactRow[]) => (
		<QueryClientProvider client={client}>
			{current.map((row) => <ArtifactThumbnail key={row.path} row={row} />)}
		</QueryClientProvider>
	);
	const view = render(wrap(rows));
	return { ...view, client, rerender: (current: ArtifactRow[]) => view.rerender(wrap(current)) };
}

describe("local video artifact thumbnails", () => {
	const RAW = "http://127.0.0.1:3001/api/v1/sessions/session-1/preview/files/renders/clip.mp4?source=artifact&raw=true";
	const local = (path: string, rawUrl: string): ArtifactRow => ({ path, name: path, kind: "file", updatedAt: VERSION, sessionId: "session-1", sessionTitle: "Local output", rawUrl });

	const versioned = (url: string, version = VERSION) => `${url}&v=${encodeURIComponent(version)}`;
	const state = (container: HTMLElement) => container.querySelector("[data-preview-state]")?.getAttribute("data-preview-state");
	const placeholderIcon = (container: HTMLElement) => container.querySelector("svg");
	const load = vi.fn();

	function renderVideo(row: ArtifactRow = local("renders/clip.mp4", RAW), props: { previewLive?: boolean; panelVisible?: boolean } = {}) {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const wrap = (current: ArtifactRow, currentProps: typeof props) => <QueryClientProvider client={client}><ArtifactThumbnail row={current} {...currentProps} /></QueryClientProvider>;
		const view = render(wrap(row, props));
		return { container: view.container, unmount: view.unmount, update: (next: ArtifactRow, nextProps: typeof props = {}) => view.rerender(wrap(next, nextProps)) };
	}

	function videoIn(container: HTMLElement): HTMLVideoElement {
		const element = container.querySelector("video");
		if (!element) throw new Error("no video thumbnail");
		return element;
	}

	beforeEach(() => {
		mocks.fetch.mockReset();
		load.mockReset();
		vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(load);
		vi.stubGlobal("IntersectionObserver", class {
			constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
			observe() { this.callback([{ isIntersecting: true }]); }
			disconnect() {}
		});
		vi.stubGlobal("ResizeObserver", class {
			observe() {}
			unobserve() {}
			disconnect() {}
		});
	});
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it.each(["renders/clip.mp4", "take.webm", "screen.mov"])("streams a poster frame for %s with a metadata-only preload", async (path) => {
		const { container } = renderThumbnails([local(path, RAW)]);

		const video = await waitFor(() => {
			const element = container.querySelector("video");
			expect(element).not.toBeNull();
			return element as HTMLVideoElement;
		});
		expect(video).toHaveAttribute("src", versioned(RAW));
		expect(video).toHaveAttribute("preload", "metadata");
		expect(video).toHaveAttribute("crossorigin", "anonymous");
		expect(video.muted).toBe(true);
		expect(video).not.toHaveAttribute("controls");
		expect(video).not.toHaveAttribute("autoplay");
		expect(screen.queryByTitle("No preview available")).not.toBeInTheDocument();
		expect(mocks.fetch).not.toHaveBeenCalled();
	});

	it("falls back to the placeholder when the video cannot be decoded", async () => {
		const { container } = renderThumbnails([local("renders/clip.mp4", RAW)]);

		const video = await waitFor(() => {
			const element = container.querySelector("video");
			expect(element).not.toBeNull();
			return element as HTMLVideoElement;
		});
		fireEvent.error(video);
		expect(await screen.findByTitle("No preview available")).toBeInTheDocument();
		expect(container.querySelector("video")).toBeNull();
	});

	it.each(["loadeddata", "canplay"])("stays loading behind the file icon until %s", (event) => {
		const { container } = renderVideo();

		expect(state(container)).toBe("loading");
		expect(placeholderIcon(container)).not.toBeNull();
		fireEvent.loadedMetadata(videoIn(container));
		expect(state(container)).toBe("loading");

		fireEvent(videoIn(container), new Event(event));
		expect(state(container)).toBe("content");
		expect(placeholderIcon(container)).toBeNull();
	});

	it("cache-busts by version and waits for the new version's first frame", () => {
		const row = local("renders/clip.mp4", RAW);
		const { container, update } = renderVideo(row);
		fireEvent.loadedData(videoIn(container));
		expect(state(container)).toBe("content");

		update({ ...row, updatedAt: "2026-10-29T10:00:00+05:30" });
		expect(videoIn(container)).toHaveAttribute("src", versioned(RAW, "2026-10-29T10:00:00+05:30"));
		expect(state(container)).toBe("loading");
		fireEvent.loadedData(videoIn(container));
		expect(state(container)).toBe("content");
	});

	it("starts a query string when the URL has none", () => {
		const url = "http://127.0.0.1:3001/clip.mp4";
		const { container } = renderVideo(local("clip.mp4", url));
		expect(videoIn(container)).toHaveAttribute("src", `${url}?v=${encodeURIComponent(VERSION)}`);
	});

	it("shows the icon without a video past the live-preview cap, in a state its snapshot can be taken from", () => {
		const { container } = renderVideo(undefined, { previewLive: false });
		expect(container.querySelector("video")).toBeNull();
		expect(screen.getByTitle("No preview available")).toBeInTheDocument();
		expect(state(container)).toBe("unavailable");
	});

	it.each([
		{ reason: "its panel hides", props: { panelVisible: false }, hidden: "loading" },
		{ reason: "it loses its live preview", props: { previewLive: false }, hidden: "unavailable" },
	])("releases the video when $reason and loads it again on return", ({ props, hidden }) => {
		const row = local("renders/clip.mp4", RAW);
		const { container, update } = renderVideo(row);
		const first = videoIn(container);
		fireEvent.loadedData(first);

		update(row, props);
		expect(container.querySelector("video")).toBeNull();
		expect(state(container)).toBe(hidden);
		expect(first).not.toHaveAttribute("src");
		expect(load.mock.contexts).toEqual([first]);

		update(row);
		expect(videoIn(container)).toHaveAttribute("src", versioned(RAW));
		expect(state(container)).toBe("loading");
	});

	it("releases the video's connection when the card unmounts", () => {
		const { container, unmount } = renderVideo();
		const video = videoIn(container);
		unmount();
		expect(video).not.toHaveAttribute("src");
		expect(load.mock.contexts).toEqual([video]);
	});

	it("loads the video again when a hidden Activity is revealed", () => {
		const client = new QueryClient();
		const wrap = (mode: "visible" | "hidden") => <QueryClientProvider client={client}><Activity mode={mode}><ArtifactThumbnail row={local("renders/clip.mp4", RAW)} /></Activity></QueryClientProvider>;
		const { container, rerender } = render(wrap("visible"));
		const video = videoIn(container);
		fireEvent.loadedData(video);

		rerender(wrap("hidden"));
		expect(video).not.toHaveAttribute("src");

		rerender(wrap("visible"));
		expect(videoIn(container)).toBe(video);
		expect(video).toHaveAttribute("src", versioned(RAW));
		expect(state(container)).toBe("loading");
		fireEvent.loadedData(video);
		expect(state(container)).toBe("content");
	});

	it("reports an error before or after the first frame, and tries again for a new version", () => {
		const row = local("renders/clip.mp4", RAW);
		const { container, update } = renderVideo(row);
		fireEvent.error(videoIn(container));
		expect(state(container)).toBe("error");

		update({ ...row, updatedAt: "2026-10-29T10:00:00Z" });
		expect(state(container)).toBe("loading");
		fireEvent.loadedData(videoIn(container));
		fireEvent.error(videoIn(container));
		expect(state(container)).toBe("error");
		expect(screen.getByTitle("No preview available")).toBeInTheDocument();
	});
});

describe("remote host artifact thumbnails", () => {
	const PROXY = "http://ao-preview-abc123.localhost:4100/report.html?raw=true";
	const remote = (overrides: Partial<ArtifactRow> = {}): ArtifactRow => ({
		path: "report.html",
		name: "report.html",
		kind: "html",
		updatedAt: VERSION,
		sessionId: "session-1",
		sessionTitle: "Remote output",
		hostId: "host-2",
		rawUrl: PROXY,
		...overrides,
	});
	const hostFetch = vi.fn();

	beforeEach(() => {
		mocks.access.mockReset();
		mocks.fetch.mockReset();
		// The host's file route is GET-only, as on a real host: a HEAD is refused.
		hostFetch.mockReset().mockImplementation(async (_url: string, init?: RequestInit) => new Response(null, { status: init?.method === "HEAD" ? 405 : 200 }));
		vi.stubGlobal("fetch", hostFetch);
		vi.stubGlobal("IntersectionObserver", class {
			constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
			observe() { this.callback([{ isIntersecting: true }]); }
			disconnect() {}
		});
		vi.stubGlobal("ResizeObserver", class {
			observe() {}
			unobserve() {}
			disconnect() {}
		});
	});
	afterEach(() => vi.unstubAllGlobals());

	it("frames another host's page from its proxy URL in an opaque sandbox, checked with a plain GET", async () => {
		const { container } = renderThumbnails([remote()]);

		const frame = await screen.findByTitle("report.html");
		expect(frame).toHaveAttribute("src", PROXY);
		expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-forms");
		expect(hostFetch).toHaveBeenCalledWith(PROXY, expect.objectContaining({ cache: "no-store" }));
		expect(hostFetch.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === "HEAD")).toBe(false);
		expect(mocks.fetch).not.toHaveBeenCalled();
		expect(mocks.access).not.toHaveBeenCalled();
		fireEvent.load(frame);
		await waitFor(() => expect(container.querySelector("[data-preview-state]")).toHaveAttribute("data-preview-state", "content"));
	});

	it("shows the placeholder, and reports an error, for a page the host does not have", async () => {
		hostFetch.mockImplementation(async () => new Response(null, { status: 404 }));
		const { container } = renderThumbnails([remote()]);

		expect(await screen.findByTitle("No preview available")).toBeInTheDocument();
		expect(container.querySelector("iframe")).toBeNull();
		await waitFor(() => expect(container.querySelector("[data-preview-state]")).toHaveAttribute("data-preview-state", "error"));
	});
});
