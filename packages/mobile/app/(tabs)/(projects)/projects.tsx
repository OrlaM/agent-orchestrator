import { useRouter } from "expo-router";
import { useCallback, useMemo, useRef } from "react";
import { FlatList, Platform, RefreshControl, StyleSheet, View } from "react-native";
import { BoardHeaderItems } from "../../../lib/BoardHeaderItems";
import { boardTitle } from "../../../lib/board-tabs";
import { useScrollToTopOnReselect } from "../../../lib/boardTabReselect";
import { hostedProjectKey, hostedProjectSections, type HostedProjectRow } from "../../../lib/hostedRows";
import { connectedSpawnHosts } from "../../../lib/hostRoute";
import { TitleActionButton, useInlineLargeTitle } from "../../../lib/inlineLargeTitle";
import { useTabBarFrost } from "../../../lib/frost";
import type { OrchestratorProjectRow } from "../../../lib/orchestratorView";
import { ProjectCard } from "../../../lib/project-card";
import { refreshControlColors } from "../../../lib/refreshControlColors";
import { Spinner } from "../../../lib/Spinner";
import { FreshnessLine } from "../../../lib/FreshnessLine";
import { useMachineFreshness } from "../../../lib/useMachineFreshness";
import { useApp } from "../../../lib/store";
import { UnpairedState } from "../../../lib/UnpairedState";
import type { Theme } from "../../../lib/theme";
import { useTheme, useThemedStyles } from "../../../lib/ThemeProvider";
import { useOrchestratorLauncher } from "../../../lib/useOrchestratorLauncher";
import { useRefreshActions } from "../../../lib/useRefreshActions";
import { useBoardFailure } from "../../../lib/useBoardFailure";
import { TabPageScroll } from "../../../lib/TabPageScroll";
import { space } from "../../../lib/tokens";
import { Button, EmptyState } from "../../../lib/ui";
import { reachIsLoading } from "../../../lib/machineConnection";

export { RouteErrorBoundary as ErrorBoundary } from "../../../lib/RouteErrorBoundary";

const projectRowKey = (row: HostedProjectRow) => hostedProjectKey(row.project);

export default function ProjectsScreen() {
	const t = useTheme();
	const styles = useThemedStyles(makeStyles);
	const router = useRouter();
	const {
		configured,
		loading,
		error,
		allProjects,
		hostStates,
		notificationsUnread,
		refreshAll,
	} = useApp();
	// Each card's machine dot. Changes only when some machine's state does.
	const freshness = useMachineFreshness();
	// A new person's free first hour, said where they start: an empty list.
	const freeHourLead = undefined;
	// Read again while it is offered here, so an hour used elsewhere stops showing.
	const canCreateLocalProject = useMemo(() => connectedSpawnHosts(hostStates).length > 0, [hostStates]);
	const newProject = useCallback(() => router.push("/new-project"), [router]);
	const newProjectLabel = "New project";
	// No haptic of its own: each platform's refresh control gives the feedback
	// it gives everywhere, and the Retry buttons that run it too buzz once.
	// Retry never drives the pull spinner: see useRefreshActions.
	const { refreshing, onRefresh, retrying, retry } = useRefreshActions(refreshAll);
	const unpaired = !configured && hostStates.length === 0;
	// The title's accessory: under the large title on iOS, pinned under the bar
	// on Android, where the bar's frost washed out a line placed in the page.
	// It speaks for the one machine when every project is on it; with several
	// machines, each card's machine wears its own dot.
	const freshnessLine = unpaired ? null : <FreshnessLine hostId={hostStates.length === 1 ? hostStates[0].hostId : undefined} onRetry={retry} />;
	// On iOS, New project sits at the end of the page's own title line, so
	// the bar keeps the board's items as they are. Android's large title is the
	// bar's own, on the row its actions sit on, so there it is the bar's "+".
	const largeTitle = useInlineLargeTitle(boardTitle("(projects)"), {
		action: canCreateLocalProject ? <TitleActionButton icon="add" accessibilityLabel={newProjectLabel} onPress={newProject} testID="new-project-title" /> : undefined,
		accessory: freshnessLine,
	});
	const tabBar = useTabBarFrost();
	const listRef = useRef<FlatList<HostedProjectRow>>(null);
	useScrollToTopOnReselect("(projects)", listRef);
	const fleetLoading = hostStates.length ? hostStates.some((host) => reachIsLoading(host.reach)) : loading;
	const fleetError = hostStates.length > 1
		? hostStates.every((host) => host.reach.phase === "offline")
		: Boolean(error);
	const unreadCount = (hostStates.length > 1
		? hostStates.reduce((count, host) => count + host.notificationsUnread, 0)
		: notificationsUnread) + (0);
	const { busyProjects, openOrchestrator } = useOrchestratorLauncher();
	// One list of rows, no status headers: each row already says how its
	// orchestrator is doing. The sections' order is kept, so projects that need
	// attention still come first.
	// Orchestrator Cloud's projects sit beside each machine's, marked by the cloud environment.
	const rows = useMemo(
		() => hostedProjectSections(hostStates).flatMap((section) => section.data),
		[ hostStates],
	);
	const failure = useBoardFailure();

	const showMachine = hostStates.length + (0) > 1;
	const openProject = useCallback((row: OrchestratorProjectRow) => {
		const hostId = "hostId" in row.project && typeof row.project.hostId === "string" ? row.project.hostId : undefined;
		if (!hostId) return;
		router.push({ pathname: "/project/[id]", params: { id: row.project.id, hostId } });
	}, [router]);
	const renderProjectCard = useCallback(({ item }: { item: HostedProjectRow }) => (
		<ProjectCard
			row={item}
			busy={busyProjects.has(hostedProjectKey(item.project))}
			showMachine={showMachine}
			freshness={showMachine ? freshness.get(item.project.hostId) : undefined}
			onOpenProject={openProject}
			onOrchestrator={openOrchestrator}
		/>
	), [busyProjects, freshness, openOrchestrator, openProject, showMachine]);

	if (unpaired) {
		return (
			<View style={styles.screen}>
				<TabPageScroll>
					{largeTitle.header}
					<UnpairedState />
				</TabPageScroll>
				<BoardHeaderItems unread={0} notifications={false} />
				{largeTitle.edge}
				{tabBar.frost}
			</View>
		);
	}

	return (
		<View style={styles.screen}>
			{(fleetLoading) && allProjects.length === 0 ? (
				<TabPageScroll>
					{largeTitle.header}
					{largeTitle.accessory}
					<View style={styles.center}>
						<Spinner color={t.accent} accessibilityLabel="Loading projects" />
					</View>
				</TabPageScroll>
			) : (
				<FlatList
					ref={listRef}
					data={rows}
					keyExtractor={projectRowKey}
					initialNumToRender={10}
					maxToRenderPerBatch={8}
					windowSize={7}
					contentInsetAdjustmentBehavior="automatic"
					// Android's tab bar is clear and the list runs on under it.
					contentContainerStyle={{ flexGrow: 1, paddingBottom: space.xxl + tabBar.inset }}
					refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} progressViewOffset={largeTitle.topInset} {...refreshControlColors(t)} />}
					ListHeaderComponent={<>{largeTitle.header}{largeTitle.accessory}</>}
					onScroll={largeTitle.onScroll}
					scrollEventThrottle={largeTitle.onScroll ? 16 : undefined}
					renderItem={renderProjectCard}
					ListEmptyComponent={
						fleetError ? (
							<EmptyState
								icon={hostStates.length > 1 ? "unplug" : failure.icon}
								title={hostStates.length > 1 ? "No machines connected" : failure.title}
								message={hostStates.length > 1 ? undefined : failure.hint}
								action={<Button title="Retry" icon="refresh-cw" variant="secondary" loading={retrying} onPress={retry} />}
							/>
						) : (
							<EmptyState
								icon="folder"
								title="No projects"
								message={[freeHourLead, canCreateLocalProject ? ("Add a folder from your computer or clone a repository.") : "Add a project in Orchestrator to get started."].filter(Boolean).join(" ")}
								action={canCreateLocalProject ? <Button title={newProjectLabel} icon={"plus"} onPress={newProject} /> : undefined}
							/>
						)
					}
				/>
			)}
			<BoardHeaderItems unread={unreadCount} onAdd={Platform.OS === "android" && (canCreateLocalProject) ? newProject : undefined} addLabel={newProjectLabel} />
			{largeTitle.edge}
			{tabBar.frost}
		</View>
	);
}

const makeStyles = (t: Theme) =>
	StyleSheet.create({
		// No background of its own: the stack's contentStyle paints the page. A
		// coloured view that is not a stacking context is mounted empty with its
		// children hoisted after it, which put it ahead of the list as the page's
		// first native view, so the large title and the tab bar found no scroll
		// view to follow and stayed expanded over the rows.
		screen: { flex: 1 },
		center: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 60 },
	});
