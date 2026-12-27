import { sentryErrorCode } from "../../../../packages/shared/telemetry/ao-error";
import { expect, it } from "vitest";
import { apiErrorException } from "./api-error-exception";

it("retains the daemon error code through API exception wrapping", () => {
	const error = apiErrorException({ code: "WORKSPACE_NO_READY_REPOS", message: "Workspace has no resolved repositories" });
	expect(sentryErrorCode(error)).toBe("WORKSPACE_NO_READY_REPOS");
});
