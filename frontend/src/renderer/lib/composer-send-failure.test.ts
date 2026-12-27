// @vitest-environment node
import { describe, expect, it } from "vitest";
import { sendRejectionCode } from "./composer-send-failure";

describe("composer send failure codes", () => {
	it("reports a known refusal by its own code, in upper case", () => {
		expect(sendRejectionCode("CHAT_OPEN_ELSEWHERE")).toBe("CHAT_OPEN_ELSEWHERE");
		expect(sendRejectionCode("validation_error")).toBe("VALIDATION_ERROR");
	});

	it("reports an unknown or missing refusal code as SEND_REJECTED", () => {
		expect(sendRejectionCode("SOMETHING_NEW")).toBe("SEND_REJECTED");
		expect(sendRejectionCode(undefined)).toBe("SEND_REJECTED");
	});

});
