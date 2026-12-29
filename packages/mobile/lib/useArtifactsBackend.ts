import { useMemo } from "react";
import { daemonArtifactsBackend, type ArtifactsBackend } from "./artifactsBackend";
import { holdArtifactsBackend, useHeldBackend } from "./heldBackend";
import { useAppSelector } from "./store";

export function useArtifactsBackend() {
	const config = useAppSelector((state) => state.config);
	const machine = useAppSelector((state) => state.machine);
	const live = useMemo(() => config ? daemonArtifactsBackend(config) : null, [config]);
	return { backend: useHeldBackend(live, machine, holdArtifactsBackend) };
}
