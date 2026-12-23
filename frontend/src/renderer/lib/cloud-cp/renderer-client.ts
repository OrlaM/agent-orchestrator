import type { CloudCpClient } from "./client";

export const cloudCpFetch: typeof fetch = async () => {
	throw new Error("Hosted services are unavailable.");
};

const unavailable = new Proxy({} as CloudCpClient, {
	get: (_, key) => key === "then" ? undefined : cloudCpFetch,
});

export function createRendererCloudCpClient(_baseUrl: string): CloudCpClient {
	return unavailable;
}
