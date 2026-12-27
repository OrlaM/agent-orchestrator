import { Search } from "@/components/app-icons";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useConnectedHosts } from "../../hooks/useHostConnection";
import { labelForHost } from "../../lib/host-clients";
import { LOCAL_HOST } from "../../lib/hosts";
import { useHarnessAutoUpdateStore } from "../../stores/harness-auto-update-store";
import type { HarnessDiagnosticsRequest } from "../../stores/ui-store";
import { Switch } from "../ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { LocalHarnessContent } from "./harness/LocalHarnessContent";
import { SettingsOptionMenu } from "./SettingsOptionMenu";
import { SettingsSection } from "./SettingsSection";

export type HarnessView = "local" | "cloud";

/** The picker's value for Cloud; daemon host ids (`h_…`) never take this form. */

export function HarnessSettingsSection({
	focusAgentId,
	hostId,
	startLogin = false,
	showDiagnostics,
	titleHidden = false,
}: {
	focusAgentId?: string;
	hostId?: string;
	initialView?: HarnessView;
	/** The user picked a view, so a default that settles later leaves it alone. */
	onViewChange?: (view: HarnessView) => void;
	/** Start focusAgentId's local login flow once its row is ready (a shortcut from a login error elsewhere). */
	startLogin?: boolean;
	/** Open focusAgentId's local install or update diagnostics (a shortcut from a failed update notice). */
	showDiagnostics?: HarnessDiagnosticsRequest;
	titleHidden?: boolean;
}) {
	const { t } = useTranslation();
	const [search, setSearch] = useState("");
	const connected = useConnectedHosts();
	const [selectedHostId, setSelectedHostId] = useState(hostId ?? LOCAL_HOST);
	useEffect(() => setSelectedHostId(hostId ?? LOCAL_HOST), [hostId]);
	const remoteOffline = selectedHostId !== LOCAL_HOST && !connected.includes(selectedHostId);
	// An open harness page replaces the list, so its search and filters step aside.
	const [detailOpen, setDetailOpen] = useState(false);
	const showToolbar = !detailOpen;

	const whereOptions = [
		{ value: LOCAL_HOST, label: t("settings.harness.thisComputer") },
		...connected.map((id) => ({ value: id, label: labelForHost(id) ?? id, group: t("remote.hosts") })),
		...(remoteOffline ? [{ value: selectedHostId, label: t("remote.hostLabel", { hostId: selectedHostId }), group: t("remote.hosts") }] : []),
	];
	return <SettingsSection
		title={t("settings.harness")}
		titleHidden={titleHidden}
		sectionId="harness"
		toolbar={showToolbar ? (<div className="flex shrink-0 items-center gap-2 pb-3">
			<label data-field="search" className="flex h-(--size-control-form) min-w-0 flex-1 items-center gap-2 rounded-(--radius-control) border border-(--color-border-settings-input) bg-(--color-bg-settings-input) px-3">
				<Search aria-hidden="true" className="size-icon-md shrink-0 text-muted-foreground" />
				<span className="sr-only">{t("settings.harness.search")}</span>
				<input aria-label={t("settings.harness.search")} className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground" placeholder={t("settings.harness.searchPlaceholder")} value={search} onChange={(event) => setSearch(event.target.value)} />
			</label>
			{whereOptions.length > 1 ? <SettingsOptionMenu
				aria-label={t("settings.harness.runsOn")}
				value={selectedHostId}
				options={whereOptions}
				onChange={setSelectedHostId}
				triggerClassName="w-fit max-w-60 shrink-0"
			/> : null}
			{selectedHostId === LOCAL_HOST ? <HarnessAutoUpdateToggle /> : null}
		</div>) : null}
	>
		{showToolbar && selectedHostId !== LOCAL_HOST && !remoteOffline ? <p className="text-xs text-muted-foreground">{t("settings.harness.remoteBrowserAuthNote")}</p> : null}
		{remoteOffline ? <p className="text-xs text-error" role="alert">{t("remote.hostOffline")}</p> : <LocalHarnessContent key={selectedHostId} focusAgentId={focusAgentId} hostId={selectedHostId === LOCAL_HOST ? undefined : selectedHostId} search={search} onDetailChange={setDetailOpen} startLogin={startLogin && selectedHostId === (hostId ?? LOCAL_HOST)} showDiagnostics={selectedHostId === (hostId ?? LOCAL_HOST) ? showDiagnostics : undefined} />}
	</SettingsSection>;
}

function HarnessAutoUpdateToggle() {
	const { t } = useTranslation();
	const enabled = useHarnessAutoUpdateStore((state) => state.enabled);
	const setEnabled = useHarnessAutoUpdateStore((state) => state.setEnabled);
	return <Tooltip>
		<TooltipTrigger asChild>
			<label className="flex h-(--size-control-form) shrink-0 items-center gap-2 rounded-(--radius-control) border border-(--color-border-settings-input) bg-(--color-bg-settings-input) px-3 text-sm text-foreground">
				<span aria-hidden="true">{t("settings.harness.autoUpdateShort")}</span>
				<Switch aria-label={t("settings.harness.autoUpdate")} checked={enabled} onCheckedChange={setEnabled} />
			</label>
		</TooltipTrigger>
		<TooltipContent className="max-w-xs">{t("settings.harness.autoUpdateHelp")}</TooltipContent>
	</Tooltip>;
}
