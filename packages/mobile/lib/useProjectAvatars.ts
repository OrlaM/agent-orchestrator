import AsyncStorage from "@react-native-async-storage/async-storage";
import { Directory, File, Paths } from "expo-file-system";
import { useCallback, useEffect, useState } from "react";
import { hostedProjectKey, type HostedProject } from "./hostedRows";
const URLS_KEY = "ao.projectAvatarUrls";
const DIRECTORY = "project-avatars";

let stored: Record<string, string> | null = null;
let storedLoad: Promise<void> | null = null;
/** Picture URL -> its file's URI, once on disk. */
const files = new Map<string, string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function loadStored(): Promise<void> {
	storedLoad ??= AsyncStorage.getItem(URLS_KEY)
		.then((raw) => {
			const parsed: unknown = raw ? JSON.parse(raw) : {};
			stored = parsed && typeof parsed === "object"
				? Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
				: {};
		})
		.catch(() => { stored = {}; })
		.finally(notify);
	return storedLoad;
}

/** The picture's file name: a hash of its URL, so a new picture gets a new file. */
export function avatarFileName(url: string): string {
	let hash = 0x811c9dc5;
	for (let index = 0; index < url.length; index++) hash = Math.imul(hash ^ url.charCodeAt(index), 0x01000193);
	return `${(hash >>> 0).toString(16).padStart(8, "0")}-${url.length}`;
}

function directory(): Directory {
	const dir = new Directory(Paths.cache, DIRECTORY);
	if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
	return dir;
}

/** The picture's file, when it is already on disk. */
function keptFile(url: string): string | undefined {
	const known = files.get(url);
	if (known) return known;
	try {
		const file = new File(directory(), avatarFileName(url));
		if (!(file.exists && (file.size ?? 0) > 0)) return undefined;
		files.set(url, file.uri);
		return file.uri;
	} catch {
		return undefined;
	}
}

export function forgetProjectAvatar(uri: string) {
	for (const [url, fileUri] of files) {
		if (fileUri !== uri) continue;
		files.delete(url);
		try { new File(uri).delete(); } catch { /* already gone */ }
	}
}

export function useProjectAvatars(projects: readonly HostedProject[]): ReadonlyMap<string, string> {
	const [, setVersion] = useState(0);
	const bump = useCallback(() => setVersion((version) => version + 1), []);
	useEffect(() => {
		listeners.add(bump);
		void loadStored();
		return () => { listeners.delete(bump); };
	}, [bump]);

	const pictures = new Map<string, string>();
	for (const project of projects) {
		const key = hostedProjectKey(project);
		const url = stored?.[key];
		const file = url && keptFile(url);
		if (file) pictures.set(key, file);
	}
	return pictures;
}
