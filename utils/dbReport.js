// utils/dbReport.js – shared helpers for the DB scripts (CSV export, saving to test-results/)
import fs from "fs";
import path from "path";
import { test } from "@playwright/test";

/** Rows (array of objects) → CSV text. Every value is quoted, so commas/quotes/newlines in data are safe. */
export const csv = (rows) =>
  !rows?.length
    ? ""
    : [
        Object.keys(rows[0]).join(","),
        ...rows.map((row) =>
          Object.values(row)
            .map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`)
            .join(",")
        ),
      ].join("\n");

/**
 * Writes `data` to test-results/<name> (creating the folder) and returns the full path.
 * When called inside a test, the file is also attached to that test, so it shows up in the
 * Playwright HTML report – and, if the test fails, the email reporter attaches it to the email.
 */
export const save = (name, data) => {
  const filePath = path.join(process.cwd(), "test-results", name);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, data);
  if (data) {
    try {
      test.info().attachments.push({
        name: path.basename(name),
        path: filePath,
        contentType: name.endsWith(".csv") ? "text/csv" : "text/plain",
      });
    } catch { /* not inside a test – just save the file */ }
  }
  return filePath;
};

/** Date → "YYYY-MM-DD HH:MM:SS" (UTC), the format the SQL queries use. */
export const toSqlDateTime = (d) => d.toISOString().slice(0, 19).replace("T", " ");
