import { describe, expect, it } from "vitest";
import { openGitlabPage } from "../src/gitlab/open";

const ORIGIN = "https://gl.example.com";

describe("openGitlabPage", () => {
  it("opens only https pages on the configured origin", () => {
    const surface = {
      urls: [] as string[],
      openUrl(u: string) {
        surface.urls.push(u);
      },
    };
    const lines: string[] = [];
    const log = (l: string) => lines.push(l);
    const job = `${ORIGIN}/h2k/app/-/jobs/9`;
    expect(openGitlabPage(surface, job, ORIGIN, log)).toBe(true);
    expect(openGitlabPage(surface, `${ORIGIN}:443/h2k/app/-/pipelines/5`, ORIGIN, log)).toBe(true);

    const refused = [
      "http://gl.example.com/h2k/app/-/jobs/9",
      "https://gl.example.com.evil.test/h2k/app",
      "https://evil.test/h2k/app",
      "https://gl.example.com:8443/h2k/app",
      "https://user@gl.example.com/h2k/app",
      "javascript:alert(1)",
      "not a url",
      "",
    ];
    for (const url of refused) expect(openGitlabPage(surface, url, ORIGIN, log)).toBe(false);
    // a malformed or non-https configured origin opens nothing
    expect(openGitlabPage(surface, job, "http://gl.example.com", log)).toBe(false);
    expect(openGitlabPage(surface, job, "", log)).toBe(false);

    // what was checked is what is opened: the parsed address
    expect(surface.urls).toEqual([job, `${ORIGIN}/h2k/app/-/pipelines/5`]);
    expect(lines).toHaveLength(refused.length + 2);
    // the refusal never names the address
    for (const l of lines) expect(l).toBe("gitlab open refused: other host");
  });
});
