/**
 * The pull request events AO reports into a session's chat (failing CI, review
 * comments, a changes-requested review, merge conflicts), as the desktop and
 * mobile timelines draw them.
 *
 * Local sessions carry them only as AO's message text, which each app reads.
 * AO Cloud sends the event itself with the message (the Cloud contract's
 * ChatAutomation): `cloudPullRequestAutomation` reads that.
 */

// `repository` is owner/name on the forge, when AO says it (AO Cloud does).
export type PullRequestRef = { number: number; title?: string; url?: string; repository?: string };
export type FailedCheck = { name: string; url?: string; log?: string };
export type ReviewComment = { path?: string; line?: number; author: string; body: string };

export type PullRequestAutomation =
	| { kind: "ciFailing"; pr: PullRequestRef; checks: FailedCheck[] }
	// `at` is when the event happened on the forge; absent when AO does not know it.
	| { kind: "reviewComments"; pr: PullRequestRef; comments: ReviewComment[]; at?: string }
	| { kind: "changesRequested"; pr: PullRequestRef; author?: string; body: string; at?: string }
	| { kind: "mergeConflict"; pr: PullRequestRef };

/** The login AO names a reviewer by when the forge gives none (a deleted account). */
export const UNKNOWN_REVIEWER = "unknown reviewer";

// A pull request's own link: the URL without the query or fragment a review's
// or a comment's link adds.
const pullRequestLink = (url: string) => url.replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();

/**
 * Whether two references name the same pull request: the same number, in the
 * same repository when both say which (by name, else by link). A session can
 * hold pull requests in several repositories, and their numbers repeat.
 */
export function samePullRequest(a: PullRequestRef, b: PullRequestRef): boolean {
	if (a.number !== b.number) return false;
	if (a.repository && b.repository) return a.repository.toLowerCase() === b.repository.toLowerCase();
	if (a.url && b.url) return pullRequestLink(a.url) === pullRequestLink(b.url);
	return true;
}
