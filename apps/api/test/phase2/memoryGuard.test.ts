import { describe, expect, it } from "vitest";
import { checkMemory, heapUse, onMemoryPressure } from "../../src/lib/memoryGuard.js";

describe("memory guard", () => {
  it("leaves caches alone below the threshold", () => {
    let ran = 0;
    onMemoryPressure("probe-low", () => ++ran);
    expect(checkMemory(99)).toBeNull();
    expect(ran).toBe(0);
  });

  it("runs every shedder past the threshold, even when one throws", () => {
    let ran = 0;
    onMemoryPressure("boom", () => {
      throw new Error("shedder broke");
    });
    onMemoryPressure("probe-high", () => ++ran);
    const dropped = checkMemory(0);
    expect(dropped).not.toBeNull();
    expect(dropped!["probe-high"]).toBe(1);
    expect(ran).toBe(1);
  });

  it("reports heap use against the V8 limit", () => {
    const h = heapUse();
    expect(h.limit).toBeGreaterThan(h.used);
    expect(h.pct).toBeGreaterThan(0);
  });
});
