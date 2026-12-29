import { CornerDownLeft, FolderOpen, GitFork, LoaderCircle, Search } from "@/components/app-icons";
import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { projectAvatarKey, useProjectAvatars } from "../../hooks/useProjectAvatars";
import { type CloneProgress, usePreparedClone } from "../../hooks/usePreparedClone";
import { checkRepo, isRepoFolderRefusal } from "../../hooks/useRepoSetup";
import { useRemoteHostWorkspacesQuery, useWorkspaceQuery } from "../../hooks/useWorkspaceQuery";
import { apiErrorCode, apiErrorMessage } from "../../lib/api-client";
import { botRepoCandidates } from "../../lib/bot-setup";
import { aoBridge } from "../../lib/bridge";
import { LOCAL_HOST } from "../../lib/hosts";
import { checkRepos, repoFailuresText } from "../../lib/repo-add";
import { repositoryOwnerAvatar } from "../../lib/repository-avatar";
import { savedRemoteHosts, subscribeSavedRemoteHosts } from "../../lib/saved-remote-hosts";
import { cn } from "../../lib/utils";
import { STANDALONE_WORKSPACE_ID, type WorkspaceSummary } from "../../types/workspace";
import { BotRepoSetupQueue, type BotRepoToSetUp } from "../bots/BotRepoSetup";
import { cloneParentKey, clonePhaseKeys, joinCloneDestination, lastCloneParent, repositoryNameFromGitUrl } from "../CloneRepositoryDialog";
import { ProjectIcon } from "../ProjectIcon";
import { RemoteDirectoryPicker } from "../RemoteDirectoryPicker";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Label } from "../ui/label";
import { Pressable } from "../ui/pressable";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { OnboardingBack, OnboardingDialog, PreviewMascot } from "./OnboardingDialog";

/** A repo the orchestrator will coordinate: a folder (or, in Cloud, a GitHub URL) and its name. */
export type PickedRepo = { path: string; name: string };
/** A repo added in the pop-up: a folder on the machine it is made on, or a link cloned when Continue is pressed (`path` once cloned). */
type AddedRepo = { key: string; name: string; path?: string; clone?: { url: string; parent: string } };
/** The repos step's picks, kept while Back visits the earlier steps. `localPicked` is unset until a row is ticked. `hostId` is the self-hosted machine it runs on, unset for this computer. */
export type RepoDraft = { hostId?: string; localPicked?: string[]; added?: AddedRepo[]; };

const NO_WORKSPACES: WorkspaceSummary[] = [];

function baseName(path: string) {
	return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
}

function homeShort(path: string) {
	return path.replace(/^\/(?:Users|home)\/[^/]+/, "~");
}

/** The 20px slot a row's avatar or icon sits in, as the sidebar's project rows draw it. */
function RepoSlot({ children }: { children: ReactNode }) {
	return <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">{children}</span>;
}

/** A repo's owner avatar, or its letter tile while it loads and when there is none. */
function RepoAvatar({ seed, name, avatarUrl }: { seed: string; name: string; avatarUrl?: string }) {
	return <RepoSlot><ProjectIcon avatarUrl={avatarUrl} className="size-5" expanded={false} name={name} seed={seed} /></RepoSlot>;
}

function remoteAvatar(url: string) {
	return repositoryOwnerAvatar(url)?.url;
}

const REPO_ROW_CLASS = "flex min-h-9 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-control";

/** One repo: its avatar, name and where it is. The whole row ticks it; while it clones or uploads, a spinner and what is happening. */
function RepoRow({ tile, name, detail, busy, warning, checked, onToggle }: {
	tile: ReactNode;
	name: string;
	detail: string;
	busy?: boolean;
	warning?: string;
	checked?: boolean;
	onToggle?: (checked: boolean) => void;
}) {
	const toggleable = !busy && Boolean(onToggle);
	const body = (
		<>
			{busy ? <RepoSlot><LoaderCircle className="size-icon-sm animate-spin text-success motion-reduce:animate-none" /></RepoSlot> : tile}
			<span className="flex min-w-0 flex-1 items-baseline gap-2">
				<span className="shrink-0 font-medium text-foreground">{name}</span>
				<span title={warning} className={cn("min-w-0 truncate", warning ? "text-error" : "text-muted-foreground", busy && "chat-working-shimmer")} role={busy ? "status" : undefined}>
					{warning ?? detail}
				</span>
			</span>
			{toggleable ? <Checkbox checked={checked} aria-label={name} onCheckedChange={(value) => onToggle?.(value === true)} /> : null}
		</>
	);
	return toggleable ? (
		<label className={cn(REPO_ROW_CLASS, "hover:bg-interactive-hover")} data-repo-row={name}>{body}</label>
	) : (
		<div className={REPO_ROW_CLASS} data-repo-row={name}>{body}</div>
	);
}

/** An action above the list, drawn as a row: a bare muted icon and what it does. */
function AddRow({ icon, label, ...props }: { icon: ReactNode; label: string } & ComponentProps<typeof Pressable>) {
	return (
		<Pressable {...props} className={cn(REPO_ROW_CLASS, "text-muted-foreground hover:bg-interactive-hover hover:text-foreground disabled:opacity-50")}>
			<RepoSlot>{icon}</RepoSlot>
			<span>{label}</span>
		</Pressable>
	);
}

/** The preview on the repos step: the orchestrator and its name. */
function ReposPreview({ name, look }: { name: string; look: string }) {
	return (
		<>
			<PreviewMascot look={look} />
			<h3 className="mt-5 w-full truncate px-2 py-1 text-subtitle font-semibold text-foreground">{name.trim() || "…"}</h3>
		</>
	);
}

/** Past this many repos the list gets a filter and scrolls inside its card. */
const LONG_LIST = 6;

/**
 * The New orchestrator pop-up's last step: which repos it coordinates, with
 * where its agents work as a toggle on top. On this computer it offers the
 * local projects, a link to clone and a local folder, or the same on the
 * self-hosted machine picked under the toggle; in Cloud, after signing
 * in, the repositories its GitHub App grants and folders to upload. The ways
 * to add stay on top, with the repos listed under them. Links
 * clone, in their rows, when Continue is pressed; then `onCreate` makes it.
 */
export function NewOrchestratorRepos({ draft, onDraft, name, look, creating, made, error, onBack, onClose, onCreate }: {
	draft: RepoDraft;
	onDraft: (draft: RepoDraft) => void;
	name: string;
	look: string;
	creating: boolean;
	/** Where an earlier Continue already made it, before its repos failed to join: it stays there, as named. */
	made?: { };
	error?: string;
	onBack: () => void;
	onClose: () => void;
	onCreate: (repos: readonly PickedRepo[]) => Promise<void>;
}) {
	const { t } = useTranslation();
	const hosts = useSyncExternalStore(subscribeSavedRemoteHosts, savedRemoteHosts, savedRemoteHosts);
	const hostId = draft.hostId;
	const host = hosts.find((item) => item.hostId === hostId);
	const hostLabel = host?.label ?? hostId ?? "";
	const hostReady = !hostId || host?.status === "connected";
	const latest = useRef(draft);
	latest.current = draft;
	const update = (patch: Partial<RepoDraft>) => {
		latest.current = { ...latest.current, ...patch };
		onDraft(latest.current);
	};

	const [adding, setAdding] = useState(false);
	const [url, setUrl] = useState("");
	const [query, setQuery] = useState("");
	const [urlError, setUrlError] = useState<string>();
	const [cloneParent, setCloneParent] = useState(() => lastCloneParent(hostId).parent);
	// On a self-hosted machine its own folders are browsed here: to add one, or to clone into.
	const [browsing, setBrowsing] = useState<"repo" | "clone">();
	// What each row is doing while Continue clones it, or why it can't join.
	const [rowStatus, setRowStatus] = useState<Record<string, string>>({});
	const [blocked, setBlocked] = useState<Record<string, string>>({});
	const [working, setWorking] = useState(false);
	const [toSetUp, setToSetUp] = useState<BotRepoToSetUp[]>();
	const [stepError, setStepError] = useState<string>();
	const clone = usePreparedClone(hostId);
	useEffect(() => setAdding(false), []);
	// Every project of the machine it is made on, as folders to pick; never a folder Orchestrator owns.
	const local = useWorkspaceQuery({ enabled: !hostId });
	const remote = useRemoteHostWorkspacesQuery(hostId ?? "", { enabled: Boolean(hostId) && hostReady });
	const workspaces = (hostId ? remote.data : local.data) ?? NO_WORKSPACES;
	const localProjects = useMemo(
		() => workspaces.filter((workspace) => (workspace.hostId === hostId) && workspace.id !== STANDALONE_WORKSPACE_ID && !workspace.standaloneAgent && workspace.path && !workspace.rootManaged),
		[workspaces, hostId],
	);
	const candidates = useMemo(
		() => botRepoCandidates([], localProjects.map((workspace) => ({ path: workspace.path, name: workspace.name })), Number.POSITIVE_INFINITY),
		[localProjects],
	);
	// Each project's owner avatar, as the sidebar draws it.
	const avatars = useProjectAvatars(localProjects);
	const avatarByPath = new Map(localProjects.map((workspace) => [workspace.path, avatars.get(projectAvatarKey(workspace))]));
	const added = draft.added ?? [];
	// The first suggestion starts ticked, until a row is ticked or unticked.
	const localPicked = draft.localPicked ?? candidates.slice(0, 1).map((repo) => repo.path);
	const localRows = [
		...candidates.map((repo) => ({ key: repo.path, name: repo.name, path: repo.path as string | undefined, clone: undefined as AddedRepo["clone"] })),
		...added.filter((repo) => !candidates.some((candidate) => candidate.path === repo.key)).map((repo) => ({ key: repo.key, name: repo.name, path: repo.path, clone: repo.clone })),
	];

	// Only the latest check of a folder may mark it blocked or clear it: an older answer arriving late is dropped.
	const checkSeq = useRef<Record<string, number>>({});
	const machine = useRef(hostId);
	machine.current = hostId;
	const checkFolder = (path: string, justAdded = false) => {
		const seq = (checkSeq.current[path] ?? 0) + 1;
		checkSeq.current[path] = seq;
		const current = () => checkSeq.current[path] === seq && machine.current === hostId;
		void checkRepo(path, hostId).then(
			() => {
				if (current()) setBlocked(({ [path]: _cleared, ...rest }) => rest);
			},
			(err: unknown) => {
				if (!current() || !isRepoFolderRefusal(apiErrorCode(err))) return;
				setBlocked((now) => ({ ...now, [path]: apiErrorMessage(err, t("bots.repos.addFailed")) }));
				if (justAdded) update({ localPicked: (latest.current.localPicked ?? []).filter((item) => item !== path) });
			},
		);
	};
	const toggleLocal = (key: string, on: boolean) => {
		update({ localPicked: on ? [...localPicked.filter((item) => item !== key), key] : localPicked.filter((item) => item !== key) });
		if (on && !key.startsWith("clone:")) checkFolder(key);
	};
	const addLocal = (repo: AddedRepo) => {
		update({
			added: added.some((item) => item.key === repo.key) || candidates.some((item) => item.path === repo.key) ? added : [...added, repo],
			localPicked: localPicked.includes(repo.key) ? localPicked : [...localPicked, repo.key],
		});
		setAdding(false);
	};
	const repoName = repositoryNameFromGitUrl(url.trim());
	const addClone = () => {
		const link = url.trim();
		if (!repoName) {
			setUrlError(t("createProject.cloneInvalidUrl"));
			return;
		}
		addLocal({ key: `clone:${link}`, name: repoName, clone: { url: link, parent: cloneParent } });
		setUrl("");
		setUrlError(undefined);
	};
	const addFolders = (paths: string[]) => {
		// The folder dialog doesn't hold the window: these are the picks as they are once it closes.
		if (machine.current !== hostId || !paths.length) return;
		const now = latest.current;
		const known = now.added ?? [];
		const picked = now.localPicked ?? localPicked;
		const fresh = [...new Set(paths)];
		update({
			added: [...known, ...fresh.filter((path) => ![...known.map((item) => item.key), ...candidates.map((item) => item.path)].includes(path)).map((path) => ({ key: path, name: baseName(path), path }))],
			localPicked: [...picked, ...fresh.filter((path) => !picked.includes(path))],
		});
		setAdding(false);
		setQuery("");
		fresh.forEach((path) => checkFolder(path, true));
	};
	const openLocalFolder = async () => {
		if (hostId) {
			setBrowsing("repo");
			return;
		}
		addFolders(await aoBridge.app.chooseDirectories(t("orchestratorView.chooseRepoFolder")));
	};
	// Folders belong to one machine: another machine starts from its own projects, with nothing picked or typed for the last one.
	const pickMachine = (value: string) => {
		const next = value === LOCAL_HOST ? undefined : value;
		if (next === hostId) return;
		update({ hostId: next, localPicked: undefined, added: undefined });
		setAdding(false);
		setUrl("");
		setUrlError(undefined);
		setQuery("");
		setBlocked({});
		setStepError(undefined);
		setCloneParent(lastCloneParent(next).parent);
	};

	const busy = working || creating;
	const canMake = hostReady;
	const pickedLocalRows = localRows.filter((row) => localPicked.includes(row.key));
	const pickedBlocked = pickedLocalRows.some((row) => row.path && blocked[row.path]);
	const nothingPicked = pickedLocalRows.length === 0;

	const cloneRow = async (row: (typeof localRows)[number]): Promise<string | undefined> => {
		if (row.path || !row.clone) return row.path;
		const { url: link, parent } = row.clone;
		const label = (progress: CloneProgress | null) => (progress?.phase ? t(clonePhaseKeys[progress.phase]) : t("bots.setup.clone.cloning", { name: row.name }));
		setRowStatus((now) => ({ ...now, [row.key]: label(null) }));
		try {
			// An earlier Continue cloned it but could not keep the checkout: keep that one now instead of cloning again.
			const owned = clone.matches({ remoteUrl: link, destinationParent: parent }) ? clone.current() : null;
			let path: string;
			if (owned) {
				path = owned.path;
				await clone.cleanup();
			} else {
				const controller = new AbortController();
				const check = await clone.checkDestination({ remoteUrl: link, destinationParent: parent }, controller.signal);
				path = check.path;
				if (check.exists && !check.canUseExisting) throw new Error(t("createProject.cloneDestinationConflict", { path: check.path }));
				if (!check.exists) {
					const prepared = await clone.prepare(link, parent, (progress) => setRowStatus((now) => ({ ...now, [row.key]: label(progress) })));
					path = prepared.path;
					// Keep the checkout and drop Orchestrator's claim to clean it up: it now belongs to the orchestrator.
					await clone.cleanup();
					try {
						window.localStorage.setItem(cloneParentKey(hostId), parent);
					} catch {
						// Only the next default folder is lost.
					}
				}
			}
			const now = latest.current;
			update({ added: (now.added ?? []).map((item) => (item.key === row.key ? { ...item, path } : item)) });
			return path;
		} finally {
			setRowStatus(({ [row.key]: _done, ...rest }) => rest);
		}
	};

	const continueRepos = async () => {
		setStepError(undefined);
		setWorking(true);
		const picked: PickedRepo[] = [];
		let pending: BotRepoToSetUp[] = [];
		try {
			for (const row of pickedLocalRows) {
				const path = await cloneRow(row);
				// A clone can land in a folder that is already ticked: it joins once.
				if (path && !picked.some((repo) => repo.path === path)) picked.push({ path, name: row.name });
			}
			// A folder joins only once it's a Git repo on a remote: those that aren't are set up first.
			const { checks, failures } = await checkRepos(picked.map((repo) => repo.path), hostId);
			if (failures.length) {
				setStepError(repoFailuresText(failures, t("bots.repos.addFailed")));
				return;
			}
			pending = checks.filter((item) => !item.check.ready).map((item) => ({ ...item, hostId }));
		} catch (err) {
			setStepError(apiErrorMessage(err, t("bots.repos.cloneFailed")));
			return;
		} finally {
			setWorking(false);
		}
		if (pending.length) {
			setToSetUp(pending);
			return;
		}
		await onCreate(picked);
	};

	const folderRow = (onClick: () => void, disabled?: boolean, label = t("bots.repos.openFolder")) => (
		<AddRow icon={<FolderOpen className="size-icon-sm" />} label={label} disabled={disabled} onClick={onClick} />
	);

	let rows: ReactNode;
	let adds: ReactNode = null;
	let long = false;
	let scrolls = false;
	long = localRows.length > LONG_LIST;
	scrolls = long;
	const needle = query.trim().toLowerCase();
	// The ones added here come first, right under the ways to add, so a long list doesn't hide one that can't join.
	const listed = [...localRows.filter((row) => added.some((item) => item.key === row.key)), ...localRows.filter((row) => !added.some((item) => item.key === row.key))];
	const shown = long && needle ? listed.filter((row) => row.name.toLowerCase().includes(needle)) : listed;
	rows = (
		<>
			{shown.map((row) => {
				const status = rowStatus[row.key];
				return (
					<RepoRow
						key={row.key}
						tile={<RepoAvatar seed={row.path ?? row.key} name={row.name} avatarUrl={row.path ? avatarByPath.get(row.path) : row.clone ? remoteAvatar(row.clone.url) : undefined} />}
						name={row.name}
						detail={status ?? (row.path ? homeShort(row.path) : row.clone?.url ?? "")}
						busy={Boolean(status)}
						warning={row.path ? blocked[row.path] : undefined}
						checked={localPicked.includes(row.key)}
						onToggle={busy ? undefined : (on) => toggleLocal(row.key, on)}
					/>
				);
			})}
			{hostId && hostReady && remote.isLoading ? <div className="flex justify-center py-4"><Spinner /></div> : null}
			{shown.length === 0 && needle ? <p className="px-3 py-4 text-sm text-muted-foreground">{t("projectBots.create.noReposMatch", { query: query.trim() })}</p> : null}
		</>
	);
	// While Continue works on the picks they stay as they are: the add panel waits until it settles.
	adds = adding && !busy ? (
		<div className="flex flex-col" data-repo-add-panel="">
			<div className={cn(REPO_ROW_CLASS, "bg-interactive-hover py-0 pr-1")}>
				<RepoSlot><GitFork className="size-icon-sm" /></RepoSlot>
				<input
					aria-label={t("createProject.cloneRepositoryUrl")}
					placeholder={t("projectBots.create.cloneFromUrl")}
					value={url}
					autoFocus
					maxLength={4096}
					aria-invalid={urlError ? true : undefined}
					onChange={(event) => {
						setUrl(event.target.value);
						setUrlError(undefined);
					}}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							addClone();
						} else if (event.key === "Escape" && !url) {
							event.preventDefault();
							setAdding(false);
						}
					}}
					onBlur={() => {
						if (!url.trim()) setAdding(false);
					}}
					className="h-9 min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
				/>
				<Button variant="quiet" size="icon-sm" aria-label={t("createProject.clone")} disabled={!url.trim()} onMouseDown={(event) => event.preventDefault()} onClick={addClone}>
					<CornerDownLeft aria-hidden="true" className="size-icon-sm" />
				</Button>
			</div>
			{repoName ? (
				<div className="flex items-center gap-1 pr-1 pl-11 text-xs text-muted-foreground" data-clone-destination="">
					<span className="shrink-0">{t("createProject.cloneDestination")}</span>
					<span className="min-w-0 truncate text-foreground">{joinCloneDestination(cloneParent, repoName)}</span>
					<Button
						variant="quiet"
						size="sm"
						onMouseDown={(event) => event.preventDefault()}
						onClick={() => {
							if (hostId) {
								setBrowsing("clone");
								return;
							}
							void aoBridge.app.chooseDirectory({ title: t("orchestratorView.chooseRepoFolder") }).then((chosen) => {
								if (chosen) setCloneParent(chosen);
							});
						}}
					>
						{t("projectBots.create.changeFolder")}
					</Button>
				</div>
			) : null}
			{folderRow(() => void openLocalFolder(), busy || !hostReady, hostId ? t("bots.repos.openHostFolder", { host: hostLabel }) : undefined)}
		</div>
	) : (
		<>
			<AddRow icon={<GitFork className="size-icon-sm" />} label={t("projectBots.create.cloneFromUrl")} disabled={busy} onClick={() => setAdding(true)} />
			{folderRow(() => void openLocalFolder(), busy || !hostReady, hostId ? t("bots.repos.openHostFolder", { host: hostLabel }) : undefined)}
		</>
	);

	const shownError = stepError ?? error ?? urlError;
	return (
		<OnboardingDialog
			step="repos"
			preview={<ReposPreview name={name} look={look} />}
			heading={t("bots.setup.reposQuestion")}
			subheading={t("bots.setup.pickMore")}
			onClose={onClose}
			// Once made, it is finished with Continue or Add later rather than left without repos.
			closeDisabled={busy || Boolean(made)}
			footer={toSetUp ? null : (
				<>
					<OnboardingBack onClick={onBack} disabled={busy || Boolean(made)} />
					<Button variant="secondary" disabled={busy || (!canMake && !(made && (hostReady)))} onClick={() => void onCreate([])}>
						{t("bots.setup.later")}
					</Button>
					{canMake ? (
						<Button variant="primary" loading={busy} disabled={busy || nothingPicked || pickedBlocked} onClick={() => void continueRepos()}>
							{t("bots.setup.continue")}
						</Button>
					) : null}
				</>
			)}
		>
			{(hosts.length > 0 || hostId) ? (
				<div className="mt-3 flex items-center justify-between gap-3">
					<Label htmlFor="new-orchestrator-machine">{t("createProject.machine")}</Label>
					<Select value={hostId ?? LOCAL_HOST} disabled={busy || Boolean(made) || Boolean(toSetUp)} onValueChange={pickMachine}>
						<SelectTrigger id="new-orchestrator-machine" className="max-w-[65%]"><SelectValue /></SelectTrigger>
						<SelectContent position="popper" side="bottom" align="end" sideOffset={4}>
							<SelectItem value={LOCAL_HOST}>{t("settings.harness.thisComputer")}</SelectItem>
							{hosts.map((item) => <SelectItem key={item.hostId} value={item.hostId} disabled={item.status !== "connected"}>{item.label}</SelectItem>)}
						</SelectContent>
					</Select>
				</div>
			) : null}
			{toSetUp ? (
				<div className="mt-3">
					<BotRepoSetupQueue
						items={toSetUp}
						look={look}
						onReady={() => {
							setToSetUp(undefined);
							void onCreate(pickedLocalRows.flatMap((row) => (row.path ? [{ path: row.path, name: row.name }] : [])));
						}}
						onPickOther={(path) => {
							setToSetUp(undefined);
							update({ localPicked: localPicked.filter((key) => localRows.find((row) => row.key === key)?.path !== path) });
						}}
					/>
				</div>
			) : (
				<>
					<div role="group" aria-label={t("bots.setup.reposQuestion")} className="mt-3 flex flex-col">
						<div className={cn(long && !adding ? "grid grid-cols-2" : "flex flex-col", "mb-1")}>
							{adds}
						</div>
						{long ? (
							<div className="mb-1 flex h-9 items-center gap-2 rounded-lg bg-interactive-hover px-3">
								<Search aria-hidden="true" className="size-icon-sm shrink-0 text-muted-foreground" />
								<input
									aria-label={t("projectBots.create.filterRepos")}
									placeholder={t("projectBots.create.filterRepos")}
									value={query}
									onChange={(event) => setQuery(event.target.value)}
									className="h-full min-w-0 flex-1 bg-transparent text-control text-foreground outline-none placeholder:text-muted-foreground"
								/>
								<span className="shrink-0 text-xs text-muted-foreground">{t("projectBots.create.reposSelected", { count: pickedLocalRows.length })}</span>
							</div>
						) : null}
						<div className={cn("flex flex-col", scrolls && (adding ? "max-h-31 overflow-y-auto" : "max-h-49 overflow-y-auto"))} data-repo-list="">
							{rows}
						</div>
					</div>
					{null}
					{null}
				</>
			)}
			{!hostReady ? <p role="alert" className="mt-3 text-sm text-error">{t("remote.directoryPicker.connect", { host: hostLabel })}</p> : null}
			{hostId && browsing ? (
				<RemoteDirectoryPicker
					hostId={hostId}
					hostLabel={hostLabel}
					connected={hostReady}
					initialPath={browsing === "clone" ? cloneParent : ""}
					onClose={() => setBrowsing(undefined)}
					onChoose={(path) => {
						setBrowsing(undefined);
						if (browsing === "clone") setCloneParent(path);
						else addFolders([path]);
					}}
					onChooseMany={browsing === "repo" ? (paths) => {
						setBrowsing(undefined);
						addFolders(paths);
					} : undefined}
				/>
			) : null}
			{shownError ? <p role="alert" className="mt-3 whitespace-pre-line text-sm text-error">{shownError}</p> : null}
		</OnboardingDialog>
	);
}
