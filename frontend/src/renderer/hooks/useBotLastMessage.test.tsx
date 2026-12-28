import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { countUnreadAssistantMessages } from "../lib/bot-message-preview";
import { useBotLastMessage } from "./useBotLastMessage";

const { get } = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn() }));
vi.mock("./useOrchestratorMode", () => ({ useOrchestratorMode: () => "v2" }));
vi.mock("../lib/host-clients", async (importOriginal) => ({ ...(await importOriginal<object>()), clientForSessionHost: () => ({ GET: get }) }));

async function read() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const { result } = renderHook(() => useBotLastMessage("s"), {
		wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
	});
	await waitFor(() => expect(result.current.isSuccess).toBe(true));
	return result.current.data;
}

describe("a local V2 orchestrator's last message", () => {
	beforeEach(() => get.mockReset());

	const at = (sequence: number) => `2026-12-20T10:${String(sequence).padStart(2, "0")}:00Z`;
	const msg = (sequence: number, turnId: string, role: string, origin: string, text: string) => ({ id: `m${sequence}`, turnId, sequence, revision: 1, role, origin, text, streaming: false, createdAt: at(sequence) });
	const page = (messages: ReturnType<typeof msg>[], oldestSequence: number, hasMoreBefore: boolean) => ({
		data: {
			conversationId: "c", sessionId: "s", harness: "claude-code", mode: "chat", controller: "idle", latestSequence: 31, oldestSequence, hasMoreBefore, messages, activities: [],
			turns: [...new Set(messages.map((message) => message.turnId))].map((id) => ({ id, state: "completed", requestedAt: at(oldestSequence) })),
		},
	});

	it("looks past a tail of hidden wakes for the reply the chat shows, and keeps it unread", async () => {
		get.mockResolvedValueOnce(page([
			msg(30, "wake", "user", "automation", "Reports since your previous turn:\n\n[checkpoint] [site](ao://sessions/p/p-2)\nDone."),
			msg(31, "wake", "assistant", "provider", "Nothing new in these reports."),
		], 30, true)).mockResolvedValueOnce(page([
			msg(1, "you", "user", "human", "Ship it"),
			msg(2, "you", "assistant", "provider", "Shipped."),
		], 1, false));
		const preview = await read();
		expect(preview?.text).toBe("Shipped.");
		expect(countUnreadAssistantMessages(preview, Date.parse(at(1)), false).count).toBe(1);
		expect(get.mock.calls[1]![1].params.query).toMatchObject({ beforeSequence: 30, limit: 100 });
	});
});
