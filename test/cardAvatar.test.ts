import { expect, test } from "bun:test";
import { avatarDataUri } from "../src/core/avatar";
import { cardAvatar } from "../src/hover/avatar";

test("fast avatar results keep the image and profile link", async () => {
  const image = { dataUri: "cached", profileUrl: "https://github.com/example" };
  expect(await cardAvatar(Promise.resolve(image), "Test Author", "")).toBe(image);
});

test("a slow lookup immediately falls back to initials at the deadline", async () => {
  const email = "123+sample-user@users.noreply.github.com";
  const name = "Test Author";
  const result = await cardAvatar(new Promise(() => {}), name, email, 1);
  expect(result).toEqual({
    dataUri: avatarDataUri(name, email),
    profileUrl: "https://github.com/sample-user",
  });
});

test("a rejected lookup preserves the card without guessing a profile", async () => {
  const result = await cardAvatar(Promise.reject(new Error("offline")), "Test", "test@example.com");
  expect(result.dataUri).toStartWith("data:image/png;base64,");
  expect(result.profileUrl).toBeUndefined();
});
