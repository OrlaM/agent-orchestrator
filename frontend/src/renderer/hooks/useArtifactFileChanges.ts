import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { subscribeArtifactFileChanges } from "../lib/artifact-file-events";
import type { WorkspaceSession } from "../types/workspace";

/**
 * While enabled, rereads a session's open artifact as soon as its file
 * changes, so an agent's edits show without reopening it. A local session's
 * files are followed through the daemon's artifact stream. A cloud session's
 * ride its shared event stream: an artifact.changed event rereads the
 * session's file list, whose new updatedAt changes the open file's URL.
 */
export function useArtifactFileChanges(session: Pick<WorkspaceSession, "id">, enabled: boolean) {
	const queryClient = useQueryClient();
	useEffect(() => {
		if (!enabled || !session.id) return;
		return subscribeArtifactFileChanges(session.id, queryClient);
	}, [ enabled, queryClient, session.id]);
}
