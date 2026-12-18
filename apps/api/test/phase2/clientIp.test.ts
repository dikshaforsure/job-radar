import { describe, expect, it } from "vitest";
import { clientIpFrom } from "../../src/lib/clientIp.js";

const SECRET = "s".repeat(40);

describe("client IP from a proxy header", () => {
  it("trusts the header as is when no proxy secret is configured", () => {
    expect(clientIpFrom({ "x-client-ip": "203.0.113.7" }, "X-Client-Ip")).toBe("203.0.113.7");
  });

  it("trusts it only with the matching secret when one is configured", () => {
    expect(clientIpFrom({ "x-client-ip": "203.0.113.7", "x-proxy-secret": SECRET }, "x-client-ip", SECRET)).toBe("203.0.113.7");
    expect(clientIpFrom({ "x-client-ip": "203.0.113.7", "x-proxy-secret": "wrong" }, "x-client-ip", SECRET)).toBeUndefined();
    expect(clientIpFrom({ "x-client-ip": "203.0.113.7" }, "x-client-ip", SECRET)).toBeUndefined();
  });

  it("ignores an empty header", () => {
    expect(clientIpFrom({ "x-client-ip": "  " }, "x-client-ip")).toBeUndefined();
  });
});
