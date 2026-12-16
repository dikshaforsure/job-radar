import { createHmac } from "node:crypto";
import { expect, it } from "vitest";
import { sign } from "../src/sign.js";

it("matches the API's HMAC format", async () => {
  const expected = `sha256=${createHmac("sha256", "s".repeat(32)).update("1700000000.{\"a\":1}").digest("hex")}`;
  expect(await sign("s".repeat(32), "1700000000", '{"a":1}')).toBe(expected);
});
