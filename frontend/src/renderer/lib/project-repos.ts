export function gitHubRepositoryNameFromFolder(folderName: string): string {
	let name = folderName.trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|-+$/g, "").slice(0, 100);
	while (/[-.]$/.test(name) || /\.git$/i.test(name)) name = name.replace(/\.git$/i, "").replace(/[-.]+$/g, "");
	return name === "" ? "repo" : name;
}

/** Whether GitHub accepts name for a new repository. */
export function isValidGitHubRepositoryName(name: string): boolean {
	return /^[A-Za-z0-9._-]{1,100}$/.test(name) && !name.startsWith(".") && name !== "." && name !== ".." && !/\.git$/i.test(name);
}

export function repoDirName(repoUrl: string): string {
	let trimmed = repoUrl.trim().replace(/^\/+|\/+$/g, "");
	if (trimmed.endsWith(".git")) trimmed = trimmed.slice(0, -4);
	const name = (trimmed.split("/").pop() ?? "").replace(/[^a-zA-Z0-9._-]/g, "-");
	return name === "" || name === "." || name === ".." ? "repo" : name;
}

/** owner/name of a GitHub repository URL, or undefined when it is not one. */
export function gitHubFullName(repoUrl: string): string | undefined {
	try {
		const url = new URL(repoUrl.trim());
		if (url.protocol !== "https:" || !/^(www\.)?github\.com$/i.test(url.hostname)) return undefined;
		const parts = url.pathname.replace(/^\/+|\/+$/g, "").split("/");
		if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined;
		return `${parts[0]}/${parts[1].replace(/\.git$/, "")}`;
	} catch {
		return undefined;
	}
}

/** https://github.com/<owner>/<name>. */
export function canonicalGitHubUrl(fullName: string): string {
	return `https://github.com/${fullName}`;
}

/** Whether two repository URLs name the same GitHub repository. */
export function sameRepository(left: string, right: string): boolean {
	const a = gitHubFullName(left) ?? left.trim();
	const b = gitHubFullName(right) ?? right.trim();
	return a.toLowerCase() === b.toLowerCase();
}

export type ScriptStepDraft = { command: string; folder: string; timeout?: string };

/**
 * A step's time limit, in whole minutes, mirroring the control plane's
 * domain.ScriptStepTimeout bounds and defaults: a Setup step without its own
 * limit runs for 30 minutes (local and Cloud), a Cloud Cleanup step for 10. A
 * local Cleanup step without one has no limit.
 */
export const DEFAULT_SETUP_STEP_TIMEOUT_MINUTES = 30;
export const MIN_SCRIPT_STEP_TIMEOUT_MINUTES = 1;
export const MAX_SCRIPT_STEP_TIMEOUT_MINUTES = 120;

// The stored form of a step in another repository, written by the control
// plane's domain.RepoScriptCommand: the command run in a subshell from that
// repository's folder beside the main checkout. Keeping a plain string means a
// control plane or desktop release without per-repository steps still runs
// and keeps the step.
const repoScriptCommandPattern = /^\(\ncd -- '\.\.\/([A-Za-z0-9_.-]+)' \|\| exit 1\n([\s\S]*)\n\)$/;

// The stored form of a step with its own time limit (domain.TimedScriptCommand,
// in the control plane and the local daemon): a first line that is a shell
// comment, so a release without per-step limits keeps and runs the step.
const timedScriptCommandPattern = /^# ao-timeout: ([0-9]{1,4})m\r?\n/;

/** The stored command for a step that runs in folder beside the main checkout. */
export function repoScriptCommand(folder: string, command: string): string {
	return `(\ncd -- '../${folder}' || exit 1\n${command}\n)`;
}

/** Splits a stored step into its folder ("" for the main repository) and command. */
export function parseRepoScriptCommand(stored: string): ScriptStepDraft {
	const match = repoScriptCommandPattern.exec(stored);
	return match ? { folder: match[1] ?? "", command: match[2] ?? "" } : { folder: "", command: stored };
}

/**
 * The stored step with its own time limit; one without (undefined) is the
 * command as is and runs with its kind's default. A typed limit equal to a
 * default is kept: Setup and Cleanup have different defaults, and the limit
 * stays the step's own if a default changes.
 */
export function timedScriptCommand(minutes: number | undefined, command: string): string {
	if (minutes === undefined || minutes <= 0) return command;
	return `# ao-timeout: ${minutes}m\n${command}`;
}

/** Splits a stored step into its time limit in minutes (undefined when it sets none) and the rest. */
export function parseTimedScriptCommand(stored: string): { minutes?: number; command: string } {
	const match = timedScriptCommandPattern.exec(stored);
	if (!match) return { command: stored };
	return { minutes: Number(match[1]), command: stored.slice(match[0].length) };
}

/**
 * A typed time limit as whole minutes: undefined for "" (the default), null
 * when it is not a whole number from MIN to MAX.
 */
export function scriptStepTimeoutMinutes(text: string | undefined): number | undefined | null {
	const value = (text ?? "").trim();
	if (value === "") return undefined;
	if (!/^[0-9]+$/.test(value)) return null;
	const minutes = Number(value);
	return minutes >= MIN_SCRIPT_STEP_TIMEOUT_MINUTES && minutes <= MAX_SCRIPT_STEP_TIMEOUT_MINUTES ? minutes : null;
}

/**
 * A stored step as the editor holds it, without its repository folder (a local
 * step). Every limit it sets shows, a default's value too.
 */
export function parseLocalScriptStep(stored: string): ScriptStepDraft {
	const { minutes, command } = parseTimedScriptCommand(stored);
	return { command, folder: "", ...timeoutText(minutes) };
}

/**
 * The stored form of a local step: its command with the time limit typed for
 * it, a default's value included (a local Cleanup step without one runs
 * without a limit).
 */
export function serializeLocalScriptStep(step: ScriptStepDraft): string {
	return timedScriptCommand(scriptStepTimeoutMinutes(step.timeout) ?? undefined, step.command);
}

/** A draft's time limit for a stored one: none when the step sets none. */
function timeoutText(minutes: number | undefined): Pick<ScriptStepDraft, "timeout"> {
	return minutes === undefined ? {} : { timeout: String(minutes) };
}

/**
 * Reads stored steps. Each is a plain command, the per-repository form above,
 * either led by its own time limit, or (from an earlier build of this feature)
 * {command, repository, timeoutMinutes}. A step in the main repository's own
 * folder counts as a main repository step.
 */
