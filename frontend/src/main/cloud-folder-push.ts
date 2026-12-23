export interface PushFolderInput {
	/** The local folder, an absolute path. */
	folder: string;
	/** The repository's push path from the control plane, relative to it (pushPath). */
	pushPath: string;
	/** The branch to create; the repository's default branch. */
	branch: string;
}

export type PushFolderErrorCode =
	| "invalid_request"
	| "signed_out"
	| "folder_unavailable"
	| "folder_too_large"
	| "folder_has_repositories"
	| "shallow_repository"
	| "lfs_unsupported"
	| "file_too_large"
	| "workflows_refused"
	| "git_unavailable"
	| "import_failed"
	| "push_failed"
	| "push_forbidden"
	| "branch_exists"
	| "secret_files";

export type PushFolderResult =
	/** leftOut: the files with credentials an import did not upload (secretPathKind, contentHoldsSecret). */
	| { status: "pushed"; branch: string; commit: string; source: "head" | "import"; leftOut: string[] }
	| PushFolderFailure;

/** files: for secret_files, the secret-looking files the folder's history holds. */
export type PushFolderFailure = { status: "error"; code: PushFolderErrorCode; message: string; files?: string[] };

/**
 * What uploading a folder would do, before anything is uploaded: whether its
 * commit or its files go, and the secret-looking files an import leaves out.
 * A repository whose history holds secret-looking files is a secret_files error.
 */
export type PushFolderPreview =
	/** branch: for a repository folder ("head"), its checked-out branch; absent when HEAD is detached. */
	| { status: "ok"; source: "head" | "import"; branch?: string; leftOut: string[] }
	| PushFolderFailure;
