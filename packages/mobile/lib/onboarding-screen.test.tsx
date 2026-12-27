import { createElement, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fixtures = vi.hoisted(() => ({
	hosts: [] as { id: string }[],
	cloud: false,
	reloadConfig: vi.fn(async () => null),
	complete: vi.fn(),
	alert: vi.fn(),
	push: vi.fn(),
	replace: vi.fn(),
	offerPush: false,
	listeners: new Set<() => void>(),
	focused: true,
}));
const host = vi.hoisted(() => (name: string) => ({ children, ...props }: { children?: ReactNode }) => createElement(name, props, children));
vi.mock("react-native", () => ({
	Alert: { alert: fixtures.alert },
	Image: host("Image"),
	StyleSheet: { create: <T,>(styles: T) => styles },
	Text: host("Text"),
	View: host("View"),
}));
vi.mock("react-native-reanimated", () => ({
	default: { View: host("Animated.View") },
	Easing: { linear: (value: number) => value },
	useAnimatedStyle: () => ({}),
	useSharedValue: (value: number) => ({ value }),
	withRepeat: (value: unknown) => value,
	withTiming: (value: unknown) => value,
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock("expo-router", async () => {
	const { useSyncExternalStore } = await import("react");
	const subscribe = (listener: () => void) => { fixtures.listeners.add(listener); return () => { fixtures.listeners.delete(listener); }; };
	return {
		useIsFocused: () => useSyncExternalStore(subscribe, () => fixtures.focused),
		useNavigation: () => ({ dispatch: vi.fn(), isFocused: () => fixtures.focused }),
		useRouter: () => ({ push: fixtures.push, replace: fixtures.replace }),
	};
});
vi.mock("../lib/AppSymbol", () => ({ AppSymbol: host("AppSymbol") }));
vi.mock("../lib/hosts", () => ({ loadHosts: async () => fixtures.hosts }));
vi.mock("../lib/push", () => ({ shouldOfferPushPrompt: async () => fixtures.offerPush }));
vi.mock("../lib/onboardingNavigation", () => ({ completeOnboarding: fixtures.complete }));
vi.mock("../lib/store", () => ({
	useApp: () => ({ reloadConfig: fixtures.reloadConfig }),
	useAppSelector: (selector: (s: { reloadConfig: typeof fixtures.reloadConfig }) => unknown) => selector({ reloadConfig: fixtures.reloadConfig }),
}));
vi.mock("../lib/cloud/CloudProvider", () => ({
	useCloud: () => ({ client: { getMe: async () => { if (!fixtures.cloud) throw new Error("no cloud"); return {}; } } }),
}));
vi.mock("../lib/ui", () => ({ Button: host("Button"), MASCOT_ASPECT: 1 }));
vi.mock("../assets/mascot.png", () => ({ default: 1 }));
vi.mock("../lib/ThemeProvider", () => {
	const theme = new Proxy({}, { get: (_target, key) => `#${String(key)}` });
	return { useTheme: () => theme, useThemedStyles: (make: (t: unknown) => unknown) => make(theme) };
});
vi.mock("../lib/telemetry/events", () => ({ MOBILE_EVENTS: { onboardingStarted: "started", onboardingCompleted: "completed" } }));
vi.mock("../lib/telemetry/runtime", () => ({ mobileTelemetry: () => null }));
vi.mock("../lib/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("../lib/tokens", () => ({
	radius: { lg: 12 },
	space: new Proxy({}, { get: () => 8 }),
	type: new Proxy({}, { get: () => ({}) }),
}));
vi.mock("../lib/RouteErrorBoundary", () => ({ RouteErrorBoundary: () => null }));

import OnboardingScreen from "../app/onboarding";

const B = { id: "user_b", email: "b@example.com" };
let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	fixtures.hosts = [];
	fixtures.cloud = false;
	fixtures.focused = true;
	fixtures.offerPush = false;
	for (const mock of [fixtures.reloadConfig, fixtures.complete, fixtures.alert, fixtures.push, fixtures.replace]) mock.mockClear();
});
afterEach(() => { act(() => renderer?.unmount()); vi.unstubAllGlobals(); });

async function settle() {
	for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); });
}
async function setFocused(focused: boolean) {
	fixtures.focused = focused;
	await act(async () => { for (const listener of fixtures.listeners) listener(); });
	await settle();
}
async function mount() {
	await act(async () => { renderer = create(<OnboardingScreen />); });
	await settle();
}
it("offers direct pairing without an account", async () => {
	await mount();
	const buttons = renderer!.root.findAllByType("Button" as never);
	expect(buttons.map((button) => button.props.title)).toEqual(["Connect"]);
	buttons[0].props.onPress();
	expect(fixtures.push).toHaveBeenCalledWith("/pair?from=onboarding");
});
