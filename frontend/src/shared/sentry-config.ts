export const SAFE_FUNCTION = /^[A-Za-z_$][A-Za-z0-9_$.:<>]*$/;
export const SAFE_QUERY_KEY_HASH = /^[0-9a-f]{8}$/;

// A key root can hold data, so only its FNV-1a hash leaves the renderer.
export function queryKeyHash(root: string): string {
	let hash = 0x811c9dc5;
	for (const char of root) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193);
	return (hash >>> 0).toString(16).padStart(8, "0");
}

export const SAFE_APP_ASSET = /^assets\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,80}-[A-Za-z0-9_-]{8,16}\.(?:js|mjs)$/;

// Stack text is writable by JavaScript. Only fixed names can cross the sender.
const SAFE_FUNCTION_NAMES = new Set([
	"ChatWorkspace", "ChatWorkspaceContent", "SessionView", "LazyChunkBoundary",
	"TelemetryBoundary", "bindRendererErrorHandlers", "captureRendererException",
	"initMainSentry", "startDaemon", "startDaemonInner", "startDaemonForRestart",
]);

export function safeSentryFunctionName(value: unknown, fallback: string): string {
	return typeof value === "string" && SAFE_FUNCTION_NAMES.has(value) ? value : fallback;
}

export { safeSentryExceptionType } from "../../../packages/shared/telemetry/sentry-message";

// Keep this version mapping aligned with sentryEnvironment in the Go daemon.
export function sentryEnvironment(version: string): "unknown" | "nightly" | "development" | "stable" {
	const value = version.trim().toLowerCase();
	if (!value) return "unknown";
	if (value.includes("nightly")) return "nightly";
	if (value.includes("edge") || value.includes("pr")) return "development";
	return "stable";
}

// A daemon request id is "<hostname>/<10 random>-<counter>". Only the random
// counter suffix goes to Sentry, so a renderer API error and the daemon's own
// capture can be linked without sending the hostname. Anything else is dropped.
export const SAFE_REQUEST_ID = /^[A-Za-z0-9]{10}-\d{6,}$/;
export function safeRequestIdTag(id: unknown): string | undefined {
	if (typeof id !== "string") return undefined;
	const suffix = id.slice(id.lastIndexOf("/") + 1);
	return SAFE_REQUEST_ID.test(suffix) ? suffix : undefined;
}
