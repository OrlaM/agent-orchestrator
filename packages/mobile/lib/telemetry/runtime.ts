import type { SessionMode } from "../api";
import type { MobileTelemetry } from "./telemetry";

export function mobileTelemetry(): MobileTelemetry | null { return null; }
export function trackExperimentToggled(_change: unknown) {}
export type MobileFeature = "spawn" | "merge" | "kill" | "restore" | "conductor" | "send" | "handoff";

/** Extra allowlisted context for a feature event. `mode` distinguishes chat vs tui. */
export type FeatureContext = { mode?: SessionMode };

export function trackFeature<T>(_feature: MobileFeature, run: () => Promise<T>, _context?: FeatureContext): Promise<T> {
	return run();
}
