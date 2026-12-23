export interface CloudGate {
	cloudEnabled: boolean;
	localEnabled: boolean;
	client: string;
	loading: boolean;
}

export function useCloudGate(_enabled = true): CloudGate {
	return { cloudEnabled: false, localEnabled: true, client: "", loading: false };
}
