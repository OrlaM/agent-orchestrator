import { isCancelledError } from "@tanstack/react-query";

// A query cancelled by navigation/teardown is benign: neither the fallback UI
// nor telemetry may treat it as a crash. Shared by RouteErrorFallback and the
// route error capture path so both apply the exact same predicate.
export function isRouteCancellation(error: unknown): boolean {
	if (isCancelledError(error)) return true;
	// DOMException is not an Error subclass in every environment (e.g. jsdom),
	// so match the abort name by duck typing instead of instanceof Error.
	return (error as { name?: unknown } | null | undefined)?.name === "AbortError";
}

export function RouteErrorCapture() {
	return null;
}
