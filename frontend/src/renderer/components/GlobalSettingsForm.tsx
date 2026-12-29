import { Fragment, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { type GlobalSettingsSection as GlobalSettingsPage, type HarnessDiagnosticsRequest, useUiStore } from "../stores/ui-store";
import { globalSettingsItemsFor } from "./settings/settingsCatalog";
import { SettingsPageTitleContext } from "./settings/SettingsSection";

export type GlobalSettingsSection = GlobalSettingsPage | "all";

export function GlobalSettingsForm({
	notifications = false,
	focusAgentId,
	hostId,
	harnessView,
	onHarnessViewChange,
	startLogin,
	showDiagnostics,
	section = "all",
}: {
	/** The control plane serves mention alert preferences (SettingsDialog reads them). */
	notifications?: boolean;
	focusAgentId?: string;
	hostId?: string;
	harnessView?: "local";
	onHarnessViewChange?: (view: "local") => void;
	startLogin?: boolean;
	showDiagnostics?: HarnessDiagnosticsRequest;
	section?: GlobalSettingsSection;
}) {
	const { t } = useTranslation();
	const diagnostics = useUiStore((state) => state.developerMode && state.diagnostics);

	const developerMode = useUiStore((state) => state.developerMode);
	const all = section === "all";
	const context = { developerMode, diagnostics, notifications, focusAgentId, hostId, harnessView, onHarnessViewChange, startLogin, showDiagnostics, singlePage: !all };
	const items = globalSettingsItemsFor(section, context);
	// On a single page the pane's title names it; SettingsSection hides only a
	// heading that would repeat that title, so other section headings show.
	const pageTitle = all ? null : (items[0]?.label(t) ?? null);

	return (
		<SettingsPageTitleContext.Provider value={pageTitle}>
			<div
				aria-label={t("settings.title")}
				className="flex w-full flex-col gap-(--size-settings-section-gap)"
			>
				{items.map((item) => (
					<Fragment key={item.id}>
						<Suspense fallback={null}>{item.render(t, false, context)}</Suspense>
					</Fragment>
				))}
			</div>
		</SettingsPageTitleContext.Provider>
	);
}
