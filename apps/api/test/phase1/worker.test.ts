import "./env.js";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, pool } from "../../src/db/client.js";
import { claimImportRows, createImport, processImportBatch, rowsFromTable } from "../../src/services/careers.js";

beforeAll(async () => {
  await db.execute(sql`truncate career_import_rows, career_imports restart identity cascade`);
});
afterAll(async () => {
  await pool.end();
});

const rows = (urls: string[]) => urls.map((url, i) => ({ rowNumber: i + 2, companyName: `C${i}`, url }));
const statuses = async (id: number) => (await db.execute<{ status: string; message: string }>(sql`select status, message from career_import_rows where import_id = ${id} order by id`)).rows;

describe("career import worker", () => {
  it("claims each row exactly once across concurrent workers", async () => {
    await createImport("a.csv", rows(Array.from({ length: 12 }, (_, i) => `https://c${i}.invalid/`)), null);
    const got = (await Promise.all([claimImportRows(8), claimImportRows(8), claimImportRows(8)])).flat().map((r) => r.id);
    expect(got).toHaveLength(12);
    expect(new Set(got).size).toBe(12);
    await db.execute(sql`truncate career_import_rows, career_imports cascade`);
  });

  it("refuses private addresses (SSRF) and marks them failed", async () => {
    const r = await createImport("b.csv", rows(["http://169.254.169.254/latest", "http://127.0.0.1/careers", "http://localhost/careers", "http://[::1]/x", "http://10.0.0.5/x"]), null);
    await processImportBatch();
    const s = await statuses(r.id as unknown as number);
    // Dot-less hosts are rejected earlier, as "invalid".
    for (const x of s) expect(["failed", "invalid"]).toContain(x.status);
    expect(s.filter((x) => x.status === "failed").length).toBeGreaterThanOrEqual(3);
  });

  it("finds the header row and columns", () => {
    expect(rowsFromTable([["Sheet title"], ["Website", "Company Name"], ["acme.example", "Acme"]])).toEqual([{ rowNumber: 3, companyName: "Acme", url: "acme.example" }]);
    expect(rowsFromTable([["name", "link"], ["", ""]])).toEqual([]);
  });
});
