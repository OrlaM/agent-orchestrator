import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient, apiErrorMessage } from "../lib/api-client";
import { clientForHost } from "../lib/host-clients";
import { aoBridge } from "../lib/bridge";
import { workspaceQueryKeyForHost } from "./useWorkspaceQuery";

export type RestoreSessionResult =
	| { status: "success" }
	| { status: "not_resumable"; message: string }
	/** `code` is the daemon's error code, when it answered with one. */
	| { status: "error"; message: string; code?: string; /** A Cloud failure's raw text, for a disclosure under message. */ detail?: string };

export function useRestoreSession(): (sessionId: string, hostId?: string) => Promise<RestoreSessionResult> {
	const queryClient = useQueryClient();
	const { t } = useTranslation();

	return useCallback(
		async (sessionId: string, hostId?: string) => {

			try {
				const { data, error } = await (hostId ? clientForHost(hostId) : apiClient).POST("/api/v1/sessions/{sessionId}/restore", {
					params: { path: { sessionId } },
				});
				if (error) {
					const code = (error as { code?: string }).code;
					const message = apiErrorMessage(error, "Unable to restore session");
					if (code === "SESSION_NOT_RESUMABLE") {
						return { status: "not_resumable", message };
					}
					return { status: "error", message, code };
				}
				await Promise.all([
					queryClient.invalidateQueries({ queryKey: workspaceQueryKeyForHost(hostId) }),
					!hostId && queryClient.invalidateQueries({ queryKey: ["session", sessionId], exact: true }),
				]);
				if (data?.restoreMode === "saved_prompt") {
					void aoBridge.notifications
						.show({
							id: `restore-fallback:${hostId ?? "local"}:${sessionId}:${Date.now()}`,
							title: "Started from saved prompt",
							body: "Orchestrator could not resume the native agent session, so it started a new conversation from the saved prompt.",
						})
						.catch((err) => {
							console.warn("Unable to show restore fallback notification", err);
						});
				}
				return { status: "success" };
			} catch (err) {
				return {
					status: "error",
					message: err instanceof Error ? err.message : "Unable to restore session",
				};
			}
		},
		[queryClient, t],
	);
}
