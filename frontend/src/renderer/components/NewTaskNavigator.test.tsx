import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "../stores/ui-store";
import { STANDALONE_WORKSPACE_ID } from "../types/workspace";
import { NewTaskNavigator } from "./NewTaskNavigator";

const { navigateMock , route } = vi.hoisted(() => ({
	navigateMock: vi.fn(),
	route: { onNewChat: false, onHome: false, entry: "entry-1" },
}));

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => navigateMock,
	useRouter: () => ({ matchRoute: ({ to }: { to: string }) => (to === "/new" && route.onNewChat) || (to === "/" && route.onHome) }),
	useRouterState: ({ select }: { select: (state: { location: { state: { __TSR_key?: string } } }) => unknown }) =>
		select({ location: { state: { __TSR_key: route.entry } } }),
}));
vi.mock("../hooks/useWorkspaceQuery", () => ({
	useWorkspaceQuery: () => ({ data: [
		{ id: "proj-1", kind: "single_repo", sessions: [] },
	] }),
	useRemoteWorkspaces: () => ({ data: [] }),
	workspaceQueryKey: ["workspaces"],
	workspaceQueryKeyForHost: () => ["workspaces"],
}));

function renderNavigator(client = new QueryClient()) {
	const view = render(<QueryClientProvider client={client}><NewTaskNavigator /></QueryClientProvider>);
	return { rerender: () => view.rerender(<QueryClientProvider client={client}><NewTaskNavigator /></QueryClientProvider>) };
}

beforeEach(() => {
	navigateMock.mockReset();
	route.onNewChat = false;
	route.onHome = false;
	route.entry = "entry-1";
	useUiStore.setState({ newTaskRequest: null, provisioningProjectIds: new Set() });
});

describe("NewTaskNavigator", () => {
	it("opens the new chat page for each request, including a repeat for the same project", () => {
		renderNavigator();
		expect(navigateMock).not.toHaveBeenCalled();

		act(() => useUiStore.getState().requestNewTask("proj-1"));
		act(() => useUiStore.getState().requestNewTask("proj-1"));
		act(() => useUiStore.getState().requestNewTask("proj-2", "box-a"));
		act(() => useUiStore.getState().requestNewTask(STANDALONE_WORKSPACE_ID));

		expect(navigateMock.mock.calls.map(([target]) => target)).toEqual([
			{ to: "/new", search: { project: "proj-1", host: undefined }, replace: false },
			{ to: "/new", search: { project: "proj-1", host: undefined }, replace: false },
			{ to: "/new", search: { project: "proj-2", host: "box-a" }, replace: false },
			{ to: "/new", search: { project: undefined, host: undefined }, replace: false },
		]);
	});

	it("marks the page only for a report, so the next new chat is a normal one", () => {
		renderNavigator();
		act(() => useUiStore.getState().requestNewTask(STANDALONE_WORKSPACE_ID, undefined, { report: true }));
		act(() => useUiStore.getState().requestNewTask(STANDALONE_WORKSPACE_ID));
		expect(navigateMock.mock.calls.map(([target]) => target.search.report)).toEqual([true, undefined]);
	});

	it("replaces the new chat page rather than stacking another one", () => {
		route.onNewChat = true;
		renderNavigator();
		act(() => useUiStore.getState().requestNewTask("proj-1"));
		expect(navigateMock).toHaveBeenCalledWith({ to: "/new", search: { project: "proj-1", host: undefined }, replace: true });
	});

	it("tells an open new chat page to start fresh, since a request for the page it shows changes no URL", () => {
		route.onNewChat = true;
		renderNavigator();
		const before = useUiStore.getState().newChatResetNonce;
		act(() => useUiStore.getState().requestNewTask("proj-1"));
		expect(useUiStore.getState().newChatResetNonce).toBe(before + 1);
	});

	it("from Home, lets a starting send go before leaving: resets Home, then opens /new once Home has handed it off", async () => {
		route.onHome = true;
		useUiStore.setState({ newChatSending: true });
		renderNavigator();
		const before = useUiStore.getState().newChatResetNonce;
		act(() => useUiStore.getState().requestNewTask("proj-1"));
		expect(useUiStore.getState().newChatResetNonce).toBe(before + 1);
		expect(navigateMock).not.toHaveBeenCalled();
		// Home detaches the send and remounts (newChatPageKey); only then is it left.
		await act(async () => { useUiStore.setState((state) => ({ newChatPageKey: state.newChatPageKey + 1 })); });
		expect(navigateMock).toHaveBeenCalledWith({ to: "/new", search: { project: "proj-1", host: undefined }, replace: false });
		// With nothing in flight, Home is left at once.
		navigateMock.mockReset();
		useUiStore.setState({ newChatSending: false });
		act(() => useUiStore.getState().requestNewTask("proj-2"));
		expect(navigateMock).toHaveBeenCalledOnce();
	});

	it("drops a Home hand-off overtaken by a newer request or by leaving the page", async () => {
		vi.useFakeTimers();
		try {
			route.onHome = true;
			useUiStore.setState({ newChatSending: true });
			const view = renderNavigator();
			act(() => useUiStore.getState().requestNewTask("proj-1"));
			// The person moves to another page before Home hands off.
			route.entry = "entry-2";
			view.rerender();
			await act(async () => { vi.advanceTimersByTime(5_000); });
			expect(navigateMock).not.toHaveBeenCalled();
			// A newer request replaces an older one still waiting: only the newer opens.
			act(() => useUiStore.getState().requestNewTask("proj-2"));
			act(() => useUiStore.getState().requestNewTask("proj-3"));
			await act(async () => { vi.advanceTimersByTime(5_000); });
			expect(navigateMock.mock.calls.map(([target]) => target.search.project)).toEqual(["proj-3"]);
		} finally {
			vi.useRealTimers();
			useUiStore.setState({ newChatSending: false });
		}
	});

	it("does not replay a request raised before it mounted", () => {
		act(() => useUiStore.getState().requestNewTask("proj-1"));
		renderNavigator();
		expect(navigateMock).not.toHaveBeenCalled();
	});
});
