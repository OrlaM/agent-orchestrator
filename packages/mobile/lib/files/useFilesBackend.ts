import { useMemo } from "react";
import { holdFilesBackend, useHeldBackend } from "../heldBackend";
import { useAppSelector } from "../store";
import { daemonFilesBackend, type FilesBackend } from "./backend";

export function useFilesBackend() {
	const config = useAppSelector((state) => state.config);
	const machine = useAppSelector((state) => state.machine);
	const live = useMemo(() => config ? daemonFilesBackend(config) : null, [config]);
	return { backend: useHeldBackend(live, machine, holdFilesBackend) };
}
