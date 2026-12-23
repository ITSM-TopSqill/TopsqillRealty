import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// A spreadsheet written by a different tool than the one that made our earlier test file.
// Excel stores text in a shared table, and blank cells are simply left out; the reader must cope with both.
describe("Excel import reader", () => {
  it("reads a sheet written by another spreadsheet tool", async () => {
    const { default: readXlsxFile } = await import("read-excel-file/node");
    const rows = await readXlsxFile(readFileSync(join(__dirname, "fixtures", "excel-style.xlsx")));
    expect(rows.length).toBe(4);
    expect(rows[0]).toEqual(["name", "description", "price", "priceType"]);
    expect(rows[1][0]).toBe("Stainless Water Bottle");
    expect(rows[1][2]).toBe(799);
    expect(rows[3][2] == null || rows[3][2] === "").toBe(true);
    expect(rows[3][3]).toBe("quote_on_request");
  });
});
