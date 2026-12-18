import { describe, expect, test } from "bun:test";
import { avatarUrlCandidates, githubLoginFromEmail } from "../src/core/avatarUrl";

describe("avatarUrlCandidates", () => {
  test("noreply email with id resolves straight to the github id", () => {
    expect(avatarUrlCandidates("12345+example-user@users.noreply.github.com")).toEqual([
      "https://avatars.githubusercontent.com/u/12345?s=64&v=4",
    ]);
  });

  test("legacy noreply email resolves by username", () => {
    expect(avatarUrlCandidates("example-user@users.noreply.github.com")).toEqual([
      "https://avatars.githubusercontent.com/example-user?s=64",
    ]);
  });

  test("regular email uses a normalized SHA-256 hash", () => {
    expect(avatarUrlCandidates("Alice@Example.com", 32)).toEqual([
      "https://www.gravatar.com/avatar/ff8d9819fc0e12bf0d24892e45987e249a28dce836a85cad60e28eaaa8c6d976?s=32&d=404",
    ]);
  });

  test("non-emails yield nothing", () => {
    expect(avatarUrlCandidates("")).toEqual([]);
    expect(avatarUrlCandidates("not-an-email")).toEqual([]);
  });

  test("githubLoginFromEmail reads both noreply forms", () => {
    expect(githubLoginFromEmail("12345+example-user@users.noreply.github.com")).toBe(
      "example-user",
    );
    expect(githubLoginFromEmail("example-user@users.noreply.github.com")).toBe("example-user");
    expect(githubLoginFromEmail("test@example.com")).toBeUndefined();
    expect(githubLoginFromEmail("1+a)b[c](d@users.noreply.github.com")).toBeUndefined();
  });
});
