


// @mentions in shared Cloud sessions. A mention is a chip in the composer and
// in the timeline; it travels beside the message's text as a typed token
// ({kind, userId} or {kind, teamId}), and the agent reads only the text, where
// each chip is written as @Name.

/** People shown under "In this session" in the @ menu. */
export const IN_SESSION_LIMIT = 5;
/** At most this many people and teams in one message or steer (the contract's cap). */
export const MAX_MENTIONS = 20;

/** A mention chip in the composer: who it names, by id, and the name it shows. */
export interface ComposerMention {
	kind: "person" | "team";
	id: string;
	name: string;
}

/** A mention drawn in the timeline: as the event recorded it. */
export type TimelineMention = ComposerMention;
export interface MentionPerson { userId: string; name: string; present: boolean; inSession: boolean }
export interface MentionTeam { teamId: string; name: string }
/** Each person or team once, in the order they were first mentioned. */
export function uniqueMentions<T extends Pick<ComposerMention, "kind" | "id">>(mentions: readonly T[]): T[] {
	const seen = new Set<string>();
	return mentions.filter((mention) => {
		const key = `${mention.kind}:${mention.id}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/**
 * The workspace's name as the @ menu titles its people, or undefined for the
 * neutral title: a personal workspace is named by its owner's email, and a
 * name in the menu is never an email address.
 */
export function mentionWorkspaceName(name: string | undefined): string | undefined {
	const trimmed = name?.trim();
	return trimmed && !/[^\s@]+@[^\s@]+\.[^\s@]+/.test(trimmed) ? trimmed : undefined;
}

/** What a chip reads as in the text: `@` and the name. */
export function mentionText(mention: Pick<ComposerMention, "name">): string {
	return `@${mention.name}`;
}

/**
 * Picks each mention's `@Name` out of text, for drawing it as a chip: where a
 * mention starts the text or follows whitespace and ends where the name does.
 * Longer names win, so "@Chen Wei" is not read as "@Chen". Each `@Name` takes
 * the next mention of that name, in order, so two people who share a name (or
 * a person and a team) stay the ones written there; past the last of a name
 * it takes that name's last mention again, so a list with each person once
 * still draws every repeat. One splitter carries that order across the lines
 * of one text.
 */
export function mentionSplitter<T extends { name: string }>(mentions: readonly T[]): (text: string) => Array<string | T> {
	const queues = new Map<string, T[]>();
	for (const mention of mentions) {
		if (mention.name === "") continue;
		const queue = queues.get(mention.name) ?? [];
		queue.push(mention);
		queues.set(mention.name, queue);
	}
	const names = [...queues.keys()].sort((a, b) => b.length - a.length);
	const last = new Map<string, T>();
	const take = (name: string): T => {
		const next = queues.get(name)!.shift() ?? last.get(name)!;
		last.set(name, next);
		return next;
	};
	return (text) => {
		if (names.length === 0 || !text.includes("@")) return [text];
		const parts: Array<string | T> = [];
		let plain = "";
		let index = 0;
		while (index < text.length) {
			if (text[index] === "@" && (index === 0 || /\s/.test(text[index - 1]!))) {
				const name = names.find((candidate) => text.startsWith(`@${candidate}`, index) &&
					!continuesMentionName(text, index + candidate.length + 1));
				if (name !== undefined) {
					if (plain) parts.push(plain);
					plain = "";
					parts.push(take(name));
					index += name.length + 1;
					continue;
				}
			}
			plain += text[index];
			index += 1;
		}
		if (plain) parts.push(plain);
		return parts;
	};
}

/** Whether the character at index (a whole code point, so a letter outside the BMP counts) carries a name on. */
export function continuesMentionName(text: string, index: number): boolean {
	const point = text.codePointAt(index);
	return point !== undefined && /[\p{L}\p{N}_]/u.test(String.fromCodePoint(point));
}

/** Text with each mention's `@Name` picked out (mentionSplitter), for one piece of text. */
export function splitByMentions<T extends { name: string }>(text: string, mentions: readonly T[]): Array<string | T> {
	return mentionSplitter(mentions)(text);
}

export function isPathQuery(query: string): boolean {
	return /[/.]/.test(query);
}

function nameMatch(name: string, query: string): number | null {
	const needle = query.trim().toLowerCase();
	const haystack = name.toLowerCase();
	if (needle === "") return 0;
	if (haystack.startsWith(needle)) return 1;
	if (haystack.split(/\s+/).some((word) => word.startsWith(needle))) return 2;
	return haystack.includes(needle) ? 3 : null;
}

function byMatch<T>(items: readonly T[], name: (item: T) => string, query: string): T[] {
	return items
		.map((item, index) => ({ item, index, score: nameMatch(name(item), query) }))
		.filter((entry): entry is { item: T; index: number; score: number } => entry.score !== null)
		.sort((a, b) => a.score - b.score || a.index - b.index)
		.map((entry) => entry.item);
}

export interface MentionSections {
	inSession: MentionPerson[];
	teams: MentionTeam[];
	workspace: MentionPerson[];
}

/**
 * The @ menu's people and teams for a query, in the menu's fixed order: the
 * people in the session (those here now first, at most five), the workspace's
 * teams, then the workspace's other people. Only what the control plane
 * returned is offered (it lists only people who can open the session, and a
 * guest gets no teams or workspace people); a path query has none. The
 * control plane filters by `q` too; this keeps the menu right while a newer
 * answer is on its way.
 */
export function mentionSections(
	candidates: { people: readonly MentionPerson[]; teams: readonly MentionTeam[] } | undefined,
	query: string,
	excludeUserId?: string,
): MentionSections {
	if (!candidates || isPathQuery(query)) return { inSession: [], teams: [], workspace: [] };
	const people = byMatch(candidates.people.filter((person) => person.userId !== excludeUserId), (person) => person.name, query);
	const inSession = people.filter((person) => person.inSession);
	return {
		inSession: [...inSession.filter((person) => person.present), ...inSession.filter((person) => !person.present)].slice(0, IN_SESSION_LIMIT),
		teams: byMatch(candidates.teams, (team) => team.name, query),
		workspace: people.filter((person) => !person.inSession),
	};
}
