// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isPathQuery, mentionSections, mentionWorkspaceName, splitByMentions, } from "./composer-mentions";

describe("splitByMentions", () => {
	const chen = { kind: "person" as const, id: "u-chen", name: "Chen Wei" };
	const chenShort = { kind: "person" as const, id: "u-c", name: "Chen" };

	it("picks out each @Name at a word start, longest name first", () => {
		expect(splitByMentions("ask @Chen Wei and @Chen now", [chenShort, chen])).toEqual(["ask ", chen, " and ", chenShort, " now"]);
	});

	it("leaves an email address and a name inside a longer word alone", () => {
		expect(splitByMentions("mail ana@Chen or @Chenna", [chenShort])).toEqual(["mail ana@Chen or @Chenna"]);
	});

	it("reads a whole character after a name, so a letter outside the basic plane continues it", () => {
		const alex = { kind: "person" as const, id: "u-alex", name: "Alex" };
		expect(splitByMentions("@Alex\u{10400} hi", [alex])).toEqual(["@Alex\u{10400} hi"]);
		expect(splitByMentions("@Alex! hi", [alex])).toEqual([alex, "! hi"]);
	});

	it("gives each @Name the mention written there, in order, when a person and a team share a name", () => {
		const person = { kind: "person" as const, id: "u-platform", name: "Platform" };
		const team = { kind: "team" as const, id: "t-platform", name: "Platform" };
		expect(splitByMentions("@Platform and @Platform", [person, team])).toEqual([person, " and ", team]);
		const alexOne = { kind: "person" as const, id: "u-alex-1", name: "Alex" };
		const alexTwo = { kind: "person" as const, id: "u-alex-2", name: "Alex" };
		expect(splitByMentions("@Alex @Alex @Alex", [alexOne, alexTwo, alexOne])).toEqual([alexOne, " ", alexTwo, " ", alexOne]);
	});

	it("never names a workspace by an email address", () => {
		expect(mentionWorkspaceName("Northwind")).toBe("Northwind");
		expect(mentionWorkspaceName("someone@example.com")).toBeUndefined();
		expect(mentionWorkspaceName("  ")).toBeUndefined();
		expect(mentionWorkspaceName(undefined)).toBeUndefined();
	});

	it("still draws every repeat of a name a list holds once", () => {
		expect(splitByMentions("@Chen Wei, @Chen Wei", [chen])).toEqual([chen, ", ", chen]);
	});
});

describe("mentionSections", () => {
	const candidates = {
		people: [
			{ userId: "u-ben", name: "Ben Ortiz", present: false, inSession: true },
			{ userId: "u-chen", name: "Chen Wei", present: true, inSession: true },
			{ userId: "u-me", name: "Me", present: true, inSession: true },
			{ userId: "u-cara", name: "Cara Diaz", present: false, inSession: false },
		],
		teams: [{ teamId: "t-platform", name: "Platform" }],
	};

	it("puts the people here now first, then the rest in the session, teams, and the workspace", () => {
		const sections = mentionSections(candidates, "", "u-me");
		expect(sections.inSession.map((person) => person.userId)).toEqual(["u-chen", "u-ben"]);
		expect(sections.teams.map((team) => team.teamId)).toEqual(["t-platform"]);
		expect(sections.workspace.map((person) => person.userId)).toEqual(["u-cara"]);
	});

	it("offers nothing but files for a path", () => {
		expect(isPathQuery("src/app")).toBe(true);
		expect(mentionSections(candidates, "src/app", "u-me")).toEqual({ inSession: [], teams: [], workspace: [] });
	});
});
