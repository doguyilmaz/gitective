import { expect, test } from "bun:test";
import { isAvatarUri, readAvatar, readLimited } from "../src/core/avatarResponse";

test("avatar responses require a supported image and a successful status", async () => {
  const headers = { "content-type": "image/png; charset=binary" };
  expect(await readAvatar(new Response("abc", { headers }))).toBe("data:image/png;base64,YWJj");
  expect(await readAvatar(new Response("abc", { status: 404, headers }))).toBeUndefined();
  expect(
    await readAvatar(new Response("abc", { headers: { "content-type": "image/svg+xml" } })),
  ).toBeUndefined();
  expect(await readAvatar(new Response("", { headers }))).toBeUndefined();
  expect(isAvatarUri('data:image/png;base64,AAAA" width="1')).toBe(false);
});

test("streaming limits cancel an oversized body without relying on content length", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new Uint8Array(4));
    },
    cancel() {
      cancelled = true;
    },
  });
  expect(await readLimited(new Response(body), 6)).toBeUndefined();
  expect(cancelled).toBe(true);
});
