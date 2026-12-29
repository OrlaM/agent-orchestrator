import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ManageNotificationsPage, NotificationsSettingsSection } from "./NotificationSettings";

export function NotificationsSection(_props: { titleHidden: boolean }) {
	const { t } = useTranslation();
	const [page, setPage] = useState<"closed" | "open" | "returned">("closed");
	if (page === "open") return <ManageNotificationsPage onBack={() => setPage("returned")} />;
	return (
		<>
			<NotificationsSettingsSection onManage={() => setPage("open")} focusManage={page === "returned"} />
			<p className="px-(--settings-row-inset) text-control text-settings-muted">{t("settings.notifications.deviceNote")}</p>
		</>
	);
}
