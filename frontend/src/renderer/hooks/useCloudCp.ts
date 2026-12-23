import type { CloudCpClient } from "../lib/cloud-cp";
import { createRendererCloudCpClient } from "../lib/cloud-cp/renderer-client";

export { cloudCpFetch, createRendererCloudCpClient } from "../lib/cloud-cp/renderer-client";

export interface UseCloudCpResult {
	client: CloudCpClient;
	ready: boolean;
	loading: boolean;
	baseUrl: string;
	userId: string;
}

const local: UseCloudCpResult = {
	client: createRendererCloudCpClient(""),
	ready: false,
	loading: false,
	baseUrl: "",
	userId: "",
};

export function useCloudCp(_enabled = true): UseCloudCpResult {
	return local;
}
