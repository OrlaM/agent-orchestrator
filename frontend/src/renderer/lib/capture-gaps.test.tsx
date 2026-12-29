import { applicationErrorCode } from "../../../../packages/shared/ao-error";
import { expect, it } from "vitest";
import { apiErrorException } from "./api-error-exception";

it("retains the daemon error code through API exception wrapping", () => {
	const error = apiErrorException({ code: "WORKSPACE_NO_READY_REPOS", message: "Workspace has no resolved repositories" });
	expect(applicationErrorCode(error)).toBe("WORKSPACE_NO_READY_REPOS");
});
