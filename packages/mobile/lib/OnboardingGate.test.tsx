import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fixtures = vi.hoisted(() => ({
	pathname: "/",
	config: null as { host: string } | null,
	replace: vi.fn(),
}));
vi.mock("expo-router", () => ({
	usePathname: () => fixtures.pathname,
	useRootNavigationState: () => ({ key: "root" }),
	useRouter: () => ({ replace: fixtures.replace }),
}));
vi.mock("./store", () => ({
	useApp: () => ({ config: fixtures.config }),
	useAppSelector: <T,>(selector: (state: { config: typeof fixtures.config }) => T) => selector({ config: fixtures.config }),
}));
vi.mock("./onboardingStore", () => ({ loadOnboardingSkipped: async () => false }));

import { OnboardingGate } from "./OnboardingGate";

const MACHINE = { host: "192.168.1.20" };
// DEFAULT_CONFIG: no machine selected.
const NO_MACHINE = { host: "" };

let renderer: ReactTestRenderer | undefined;
beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	fixtures.replace.mockClear();
	fixtures.pathname = "/";
	fixtures.config = null;
});
afterEach(() => { act(() => renderer?.unmount()); vi.unstubAllGlobals(); });

async function mount() {
	await act(async () => { renderer = create(<OnboardingGate />); });
}
async function update(change: () => void) {
	change();
	await act(async () => { renderer!.update(<OnboardingGate />); });
}

it("onboards a fresh install after configuration loads", async () => {
	await mount();
	expect(fixtures.replace).not.toHaveBeenCalled();
	await update(() => { fixtures.config = NO_MACHINE; });
	expect(fixtures.replace).toHaveBeenCalledWith("/onboarding");
});
