import { useQuery } from "@tanstack/react-query";
import { assistantMessageTimes, latestBotMessagePreview, shownChatMessages, type BotMessagePreview } from "../lib/bot-message-preview";
import { clientForSessionHost } from "../lib/host-clients";
import { toSnapshot } from "./useConversation";
import { useOrchestratorMode } from "./useOrchestratorMode";

const BOT_LAST_MESSAGE_REFETCH_MS = 10_000;
/** Enough of the chat's tail that hidden reports rarely push every shown message out. */
const BOT_LAST_MESSAGE_TAIL = 20;
/** How far back, in messages, a tail of only hidden wakes looks for the last reply the chat shows. */
const HIDDEN_WAKE_LOOKBACK = 100;
/** The daemon's smallest command-output cap: the preview reads messages, never tool output. */
const BOT_LAST_MESSAGE_OUTPUT_LIMIT = 64;

export const botLastMessageQueryKey = (homeSessionId: string, hostId?: string) =>
	["bots", "last-message", hostId ?? "local", homeSessionId] as const;

async function conversationPage(homeSessionId: string, hostId: string | undefined, query: { limit: number; beforeSequence?: number }, signal?: AbortSignal) {
	const { data, error } = await clientForSessionHost(hostId).GET("/api/v1/sessions/{sessionId}/conversation", {
		params: { path: { sessionId: homeSessionId }, query: { ...query, outputLimit: BOT_LAST_MESSAGE_OUTPUT_LIMIT } },
		signal,
	});
	if (error) throw error;
	return toSnapshot(data as Parameters<typeof toSnapshot>[0]);
}

/**
 * The daemon's last message (this machine's or a host's), read from what the
 * chat shows: in Orchestrator V2 (`hideWakes`) not the replies of turns AO opened.
 */
async function daemonLastMessage(homeSessionId: string, hostId: string | undefined, hideWakes: boolean, signal?: AbortSignal): Promise<BotMessagePreview | null> {
	let page = await conversationPage(homeSessionId, hostId, { limit: BOT_LAST_MESSAGE_TAIL }, signal);
	let messages = shownChatMessages(page, hideWakes);
	let preview = latestBotMessagePreview(messages);
	if (!preview && hideWakes && page.hasMoreBefore) {
		// Hidden wakes filled the tail: the last reply the chat shows is further back.
		const older = await conversationPage(homeSessionId, hostId, { limit: HIDDEN_WAKE_LOOKBACK, beforeSequence: page.oldestSequence }, signal);
		page = { ...older, items: [...older.items, ...page.items], turns: [...older.turns, ...page.turns] };
		messages = shownChatMessages(page, hideWakes);
		preview = latestBotMessagePreview(messages);
	}
	if (!preview) {
		// Still nothing the chat shows: none is unread, unless older history may hold one.
		if (!hideWakes || !page.items.some((item) => item.kind === "message")) return null;
		return { text: "", at: "", fromUser: false, ...(page.hasMoreBefore ? {} : { assistantMessageTimes: [] }) };
	}
	const times = assistantMessageTimes(messages);
	// In V2, no reply on a page with older history says nothing: the session's own unread mark stands.
	return { ...preview, ...(times.length > 0 || !page.hasMoreBefore || !hideWakes ? { assistantMessageTimes: times } : {}), truncated: page.hasMoreBefore };
}

/**
 * The newest message a bot's chat shows (a standalone bot's or a project
 * orchestrator's): a short tail of its home session's conversation reduced by
 * {@link latestBotMessagePreview}. Null while the chat has nothing to show.
 * One in Orchestrator V2 (a Cloud one's `cloudV2`, this daemon's setting otherwise)
 * leaves out the replies its chat hides.
 */
export function useBotLastMessage(homeSessionId: string | undefined, hostId?: string) {
	const localV2 = useOrchestratorMode() === "v2";
	return useQuery({
		queryKey: [...botLastMessageQueryKey(homeSessionId ?? "", hostId), localV2],
		queryFn: async ({ signal }): Promise<BotMessagePreview | null> => {
			return daemonLastMessage(homeSessionId as string, hostId, localV2, signal);
		},
		enabled: Boolean(homeSessionId),
		refetchInterval: homeSessionId ? BOT_LAST_MESSAGE_REFETCH_MS : false,
	});
}
