import { expect, test } from "bun:test";
import { trimOutputs } from "../src/git/outputCache";

test("cache trimming skips pending reads and retains one oversized result", () => {
  const cache = new Map([
    ["pending", { outputLength: 0 }],
    ["old", { outputLength: 4 }],
    ["large", { outputLength: 12 }],
    ["otherPending", { outputLength: 0 }],
  ]);
  trimOutputs(cache, 10);
  expect([...cache.keys()]).toEqual(["pending", "large", "otherPending"]);
  cache.set("new", { outputLength: 10 });
  trimOutputs(cache, 10);
  expect([...cache.keys()]).toEqual(["pending", "otherPending", "new"]);
});
