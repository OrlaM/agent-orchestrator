import { app, safeStorage } from "electron";
import { isLinuxAppImage } from "./linux-url-handler";

export function protectedStorageAvailable(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  if (process.platform !== "linux") return true;
  const backend = safeStorage.getSelectedStorageBackend();
  return backend !== "basic_text" && backend !== "unknown";
}

export function registerAppProtocol(): void {
	if (app.isPackaged && !isLinuxAppImage(process.platform, app.isPackaged)) app.setAsDefaultProtocolClient("ao-app");
}
