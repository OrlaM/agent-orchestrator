// Application errors carry a stable code independent of their display text.
export class AoError extends Error {
	constructor(readonly code: string, message: string, options?: ErrorOptions) {
		super(message, options);
	}
}

export function safeErrorCode(value: unknown): string | undefined {
	return typeof value === "string" && /^[A-Z][A-Z0-9_]{2,63}$/.test(value) ? value : undefined;
}

export function applicationErrorCode(error: unknown): string | undefined {
	// Bound traversal for cyclic causes and non-Error rejection objects.
	for (let depth = 0; depth < 16 && error !== null && typeof error === "object"; depth++) {
		try {
			const candidate = error as { code?: unknown; cause?: unknown };
			const safe = safeErrorCode(candidate.code);
			if (safe) return safe;
			error = candidate.cause;
		} catch {
			break;
		}
	}
	return undefined;
}

