import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "../lib/api-client";
import { useOrchestratorMode } from "./useOrchestratorMode";
import { settingsQueryKey, useSettings, type Settings } from "./useSettings";

export type OrchestratorNotifications = { needsYou: boolean; routines: boolean };

/**
 * Which V2 orchestrator messages notify; undefined in V1 and on a daemon that
 * predates the setting. The daemon keeps the choice for this computer's
 * orchestrators and Orchestrator Cloud for the Cloud ones, so a change is saved
 * to both, this computer first; a control plane that predates the setting keeps
 * none. Signed in, the Cloud's switches are the person's latest choice on any
 * computer: they are the ones shown, and this computer's follow them.
 */
export function useOrchestratorNotifications() {
	const queryClient = useQueryClient();
	const { settings } = useSettings();
	const v2 = useOrchestratorMode() === "v2";
	const local = settings?.orchestratorNotifications;
	const shown: OrchestratorNotifications | undefined = local;
	const mutation = useMutation({
		mutationFn: async (body: Partial<OrchestratorNotifications>) => {
			// A Cloud answer still loading, or that failed, is asked for again: only an
			// answer says whether the Cloud keeps these switches. One that cannot be
			// read fails the save, so the two never differ without a word.
			const { data, error } = await apiClient.PATCH("/api/v1/settings/orchestrator-notifications", { body });
			if (error) throw error;
			// A refused Cloud save puts its switches back, and this computer's follow them.

			return data;
		},
		onSuccess: (saved) => {
			// Shown from the answer, so a failed re-read cannot put the old value back.
			if (saved?.orchestratorNotifications) {
				queryClient.setQueryData<Settings>(settingsQueryKey, (current) => current && { ...current, orchestratorNotifications: saved.orchestratorNotifications });
			}
			void queryClient.invalidateQueries({ queryKey: settingsQueryKey });
		},
	});
	// This computer's switches catch up with a choice made on another one, once
	// nothing is saving: a save in flight shows its own value in both.
	return {
		notifications: v2 ? shown : undefined,
		update: (change: Partial<OrchestratorNotifications>) => mutation.mutate(change),
		saving: mutation.isPending,
		failed: mutation.isError,
	};
}
