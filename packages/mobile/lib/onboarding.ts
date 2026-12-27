// Pure decision logic for first-run onboarding. Deliberately free of React
// Native / Expo imports so it can be unit-tested directly (mirroring
// `pushStatus.ts`); the AsyncStorage side lives in `onboardingStore.ts`.


/** Persisted flag: the user dismissed onboarding without pairing. */
export const ONBOARDING_SKIPPED_KEY = "ao.onboardingSkipped";

export type OnboardingInput = {
	// Whether a server is configured. `null` means "not loaded yet".
	configured: boolean | null;
	// Whether the user has dismissed onboarding. `null` means "not loaded yet".
	skipped: boolean | null;
};

export function shouldOnboard({ configured, skipped }: OnboardingInput): boolean {
	return configured === false && skipped === false;
}
