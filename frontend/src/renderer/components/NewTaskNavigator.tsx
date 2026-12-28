
import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useUiStore } from "../stores/ui-store";
import { STANDALONE_WORKSPACE_ID } from "../types/workspace";
/** How long a New Task from Home waits for Home to hand off a starting send. */
export const HOME_HANDOFF_WAIT_MS = 1500;

/**
 * Resolves once the new chat page has let a starting send go on in the
 * background (it remounts, bumping newChatPageKey), or after
 * HOME_HANDOFF_WAIT_MS: a send that has not begun its launch has nothing to hand off.
 */
function waitForHomeHandoff(pageKey: number, onDone: () => void): () => void {
	// ponytail: fixed wait for a send still loading its agents; an explicit "released" signal if that ever matters.
	const cancel = () => {
		clearTimeout(timer);
		unsubscribe();
	};
	const done = () => {
		cancel();
		onDone();
	};
	const timer = setTimeout(done, HOME_HANDOFF_WAIT_MS);
	const unsubscribe = useUiStore.subscribe((state) => {
		if (state.newChatPageKey !== pageKey) done();
	});
	return cancel;
}

// Every New Task entry point (⌘N / Ctrl+Shift+N, sidebar, topbar, board, home,
// command palette) raises the ui-store `newTaskRequest` signal. The shell is
// mounted on every route, so this opens the new chat page from anywhere; the
// nonce lets a repeat request for the same project fire again. Cloud projects
// open the same page, except Coder ones, which keep the New Task dialog and
// their own start-up.
export function NewTaskNavigator() {
	const navigate = useNavigate();
	const router = useRouter();
	const newTaskRequest = useUiStore((state) => state.newTaskRequest);
	const lastNonce = useRef(newTaskRequest?.nonce ?? 0);
	// The dialog belongs to the history entry it opened on: a navigation (Top up to Usage) puts it away.
	const entry = useRouterState({ select: (state) => state.location.state.__TSR_key });
	// A New Task from Home waiting for Home to hand off its send; cancelling it drops that navigation.
	const handoff = useRef<(() => void) | null>(null);
	useEffect(() => () => {
		handoff.current?.();
		handoff.current = null;
	}, [entry]);

	useEffect(() => {
		if (!newTaskRequest) return;
		if (newTaskRequest.nonce === lastNonce.current) return;
		const { projectId, hostId, report } = newTaskRequest;
		lastNonce.current = newTaskRequest.nonce;
		const target = projectId;
		handoff.current?.();
		handoff.current = null;
		const onNewChat = Boolean(router.matchRoute({ to: "/new" }));
		const onHome = Boolean(router.matchRoute({ to: "/" }));
		const go = () => void navigate({
			to: "/new",
			search: {
				project: target === STANDALONE_WORKSPACE_ID ? undefined : target,
				host: hostId,
				report,
			},
			replace: onNewChat,
		});
		const { newChatSending, newChatPageKey } = useUiStore.getState();
		if (onNewChat || onHome) useUiStore.setState((state) => ({ newChatResetNonce: state.newChatResetNonce + 1 }));
		// Home is a new chat page that this move unmounts: a send it is starting must be
		// let go (detach) before it goes, or /new would open on its unresolved launch.
		if (onHome && newChatSending) {
			// A newer request or a move to another page makes this one obsolete (see below).
			handoff.current = waitForHomeHandoff(newChatPageKey, () => {
				handoff.current = null;
				go();
			});
			return;
		}
		go();
	}, [entry, router, navigate, newTaskRequest]);

	return null;
}
