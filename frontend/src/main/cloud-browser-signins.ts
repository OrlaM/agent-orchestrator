import type { BrowserImportWarning } from "../shared/browser-profile-import";
export type CloudSigninSite = { site: string; cookies: number };
export type CloudSigninsPrepared = { token: string; sites: CloudSigninSite[]; warnings: BrowserImportWarning[] };
export type CloudSigninsSaved = { sites: number; cookies: number; sessions: number; failed: number };
