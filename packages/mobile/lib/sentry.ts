export function captureMobileException(_error: unknown, _meta?: unknown) {}
export function captureMobileApiError(..._args: unknown[]) {}
export function httpCategory(status: number): string {
	return status >= 500 ? "http_5xx" : "http_4xx";
}
