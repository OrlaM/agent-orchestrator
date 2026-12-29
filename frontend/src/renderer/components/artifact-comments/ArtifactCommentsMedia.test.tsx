import { describe, expect, it } from "vitest";
import { artifactCommentsKind } from "./ArtifactComments";

describe("artifactCommentsKind", () => {
	it("classifies elements, lines, images and videos; no audio, PDF or Mermaid", () => {
		expect(artifactCommentsKind("docs/guide.md")).toBe("markdown");
		expect(artifactCommentsKind("site/index.HTML")).toBe("html");
		for (const path of ["server.log", "data.csv", "config.json", "main.go", "Makefile"]) expect(artifactCommentsKind(path)).toBe("text");
		for (const path of ["shot.PNG", "logo.svg", "pic.webp"]) expect(artifactCommentsKind(path)).toBe("image");
		for (const path of ["demo.mp4", "clip.webm", "take.mov"]) expect(artifactCommentsKind(path)).toBe("video");
		for (const path of ["memo.mp3", "report.pdf", "flow.mmd"]) expect(artifactCommentsKind(path)).toBeNull();
	});
});

