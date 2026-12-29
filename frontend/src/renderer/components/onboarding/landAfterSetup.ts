import { useUiStore } from "../../stores/ui-store";

export async function landAfterSetup(
	navigate: (to: "/" | "/new") => Promise<unknown>,
	{ skipped, replay, hasProject = false, imported = false }: { skipped: boolean; replay: boolean; hasProject?: boolean; imported?: boolean },
) {
	const fresh = !skipped && !replay && !hasProject && !imported;
	await navigate(fresh ? "/new" : "/");
	if (!skipped && !fresh && !imported) useUiStore.getState().requestCreateProject();
}
