import { Stack, useRouter } from "expo-router";
import { useCallback, useLayoutEffect, useRef } from "react";
import { View } from "react-native";
import { backOr } from "../lib/backNavigation";
import { LocalProjectForm } from "../lib/localProject/LocalProjectForm";
import { useNewLocalProject } from "../lib/localProject/useNewLocalProject";
import { useFormFocus } from "../lib/formFocus";
import { useLeaveSheetThen } from "../lib/sheetHandoff";
import { Spinner } from "../lib/Spinner";
import { useTheme } from "../lib/ThemeProvider";
export { SheetErrorBoundary as ErrorBoundary } from "../lib/RouteErrorBoundary";
export default function NewProjectScreen() {
	const router = useRouter();
	const t = useTheme();
	const leave = useCallback(() => backOr(router, "/projects"), [router]);
	const leaveFor = useLeaveSheetThen(leave);
	const openProject = useCallback((hostId: string, id: string) => {
		leaveFor(() => router.push({ pathname: "/project/[id]", params: { id, hostId } }));
	}, [leaveFor, router]);
	const project = useNewLocalProject({ onCreated: openProject });
	const focus = useFormFocus();
	const create = useRef(project.create);
	useLayoutEffect(() => { create.current = project.create; });
	return (
		<View style={{ flex: 1, backgroundColor: t.bgBase }}>
			<Stack.Toolbar placement="left">
				<Stack.Toolbar.Button onPress={leave}>Cancel</Stack.Toolbar.Button>
			</Stack.Toolbar>
			<Stack.Toolbar placement="right">
				{project.busy ? (
					<Stack.Toolbar.View hidesSharedBackground>
						<Spinner accessibilityLabel="Creating project" />
					</Stack.Toolbar.View>
				) : (
					<Stack.Toolbar.Button accessibilityLabel="Create project" disabled={!project.canCreate} onPress={() => void focus.submit(() => create.current())}>Create</Stack.Toolbar.Button>
				)}
			</Stack.Toolbar>
			<LocalProjectForm project={project} focus={focus} />
		</View>
	);
}
