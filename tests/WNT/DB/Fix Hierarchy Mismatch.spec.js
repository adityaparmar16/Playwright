import { test, expect } from "@playwright/test";
import { queryDatabase } from "../../../utils/db.js";
import fs from "fs";
import path from "path";
import { csv, save } from "../../../utils/dbReport.js";

const MISMATCH_QUERY = `
SELECT
    c.team_name AS complex_name,
    cc.team_name AS costcenter_name,
    cc.id AS costcenter_id,

    c.sector_name   AS complex_sector,
    cc.sector_name  AS costcenter_sector,
    cs.team_description  AS complex_sector_desc,     -- readable name from wn_sector
    ccs.team_description AS costcenter_sector_desc,

    c.division_name AS complex_division,
    cc.division_name AS costcenter_division,

    c.region_name   AS complex_region,
    cc.region_name  AS costcenter_region,

    c.district_name AS complex_district,
    cc.district_name AS costcenter_district

FROM cafemanager.wn_complex c
JOIN cafemanager.wn_costcenter cc
    ON c.team_name = cc.complex_name
-- sector code (e.g. F00000) -> sector name (e.g. "Eurest Sector")
LEFT JOIN cafemanager.wn_sector cs  ON cs.team_name  = c.sector_name
LEFT JOIN cafemanager.wn_sector ccs ON ccs.team_name = cc.sector_name

WHERE
    cc.status = 0      -- active cost centers only: delta doesn't handle inactive ones (status = 1)
    AND (
           NOT (c.sector_name   <=> cc.sector_name)
        OR NOT (c.division_name <=> cc.division_name)
        OR NOT (c.region_name   <=> cc.region_name)
        OR NOT (c.district_name <=> cc.district_name)
    )

ORDER BY
    c.team_name,
    cc.team_name;
`;

// Inactive cost centers (status = 1) with a mismatch – not reported or fixed, only counted for the log
const INACTIVE_SKIPPED_QUERY = `
SELECT COUNT(*) AS skipped
FROM cafemanager.wn_complex c
JOIN cafemanager.wn_costcenter cc
    ON c.team_name = cc.complex_name
WHERE
    cc.status = 1
    AND (
           NOT (c.sector_name   <=> cc.sector_name)
        OR NOT (c.division_name <=> cc.division_name)
        OR NOT (c.region_name   <=> cc.region_name)
        OR NOT (c.district_name <=> cc.district_name)
    );
`;

const UPDATE_QUERY = `
UPDATE cafemanager.wn_costcenter cc
JOIN cafemanager.wn_complex c
    ON cc.complex_name = c.team_name
SET
    cc.sector_name   = c.sector_name,
    cc.division_name = c.division_name,
    cc.region_name   = c.region_name,
    cc.district_name = c.district_name
WHERE
    cc.status = 0      -- never touch inactive cost centers (status = 1)
    AND (
           NOT (cc.sector_name   <=> c.sector_name)
        OR NOT (cc.division_name <=> c.division_name)
        OR NOT (cc.region_name   <=> c.region_name)
        OR NOT (cc.district_name <=> c.district_name)
    );
`;

// Dry run (default) = find + per-field counts + diff CSV. Replaces "Complex-CC hierarchy mismatch CHECK.spec.js".
const FIELDS = ["sector", "division", "region", "district"];


// "Eurest Sector (F00000)"; just the code if it isn't in wn_sector; "(no sector)" if empty
function sectorLabel(code, name) {
  if (code == null || code === "") return "(no sector)";
  return name ? `${name} (${code})` : `${code} (not in wn_sector)`;
}

// Groups the mismatched complexes by the complex's sector (the value cost centers get updated to),
// e.g. "  Sector A (2 complexes, 5 cost centers): Complex 1, Complex 2"
function sectorSummary(mismatches) {
  const bySector = new Map(); // sector -> Map(complex -> cost center count)
  for (const row of mismatches) {
    const sector = sectorLabel(row.complex_sector, row.complex_sector_desc);
    if (!bySector.has(sector)) bySector.set(sector, new Map());
    const complexes = bySector.get(sector);
    complexes.set(row.complex_name, (complexes.get(row.complex_name) || 0) + 1);
  }
  return [...bySector]
    .sort(([a], [b]) => String(a).localeCompare(String(b)))
    .map(([sector, complexes]) => {
      const ccCount = [...complexes.values()].reduce((a, b) => a + b, 0);
      return `      ${sector} (${complexes.size} complex${complexes.size === 1 ? "" : "es"}, ${ccCount} cost center${ccCount === 1 ? "" : "s"}): ${[...complexes.keys()].join(", ")}`;
    })
    .join("\n");
}

function buildDiff(mismatches) {
  const diff = [];

  for (const row of mismatches) {
    for (const field of FIELDS) {
      const oldValue = row[`costcenter_${field}`];
      const newValue = row[`complex_${field}`];

      // NULL-safe comparison
      if (oldValue !== newValue) {
        diff.push({
          costcenter_id: row.costcenter_id,
          complex_sector: row.complex_sector ?? null,
          complex_sector_name: row.complex_sector_desc ?? null,
          complex_name: row.complex_name,
          costcenter_name: row.costcenter_name,
          field,
          current_value: field === "sector" ? sectorLabel(oldValue, row.costcenter_sector_desc) : oldValue ?? null,
          will_become: field === "sector" ? sectorLabel(newValue, row.complex_sector_desc) : newValue ?? null,
        });
      }
    }
  }

  return diff;
}

test("Fix complex vs costcenter hierarchy mismatches", async ({}, testInfo) => {
  const db = testInfo.project.metadata?.dbproduction;
  const confirm = process.env.CONFIRM_FIX === "true";
  const runId = Date.now();

  // ---------------- FIND MISMATCHES ----------------

  const mismatches = await queryDatabase(MISMATCH_QUERY, db);

  const [{ skipped = 0 } = {}] = await queryDatabase(INACTIVE_SKIPPED_QUERY, db);
  if (Number(skipped) > 0) {
    console.log(`Skipped ${skipped} mismatch(es) on inactive cost centers (status = 1) – delta doesn't handle them.`);
  }

  if (mismatches.length === 0) {
    console.log("No mismatches found. Nothing to fix.");
    return;
  }

  const diff = buildDiff(mismatches);

  // save() also attaches the CSV to the report / email
  const beforeFile = save(`hierarchy_diff_before_${runId}.csv`, csv(diff));

  console.log(`
    Mismatches found: ${mismatches.length}
    Field-level changes: ${diff.length}
    Complexes: ${new Set(mismatches.map((x) => x.complex_name)).size}

    Complexes by sector:
${sectorSummary(mismatches)}

    By field:
      Sector: ${diff.filter((d) => d.field === "sector").length}
      Division: ${diff.filter((d) => d.field === "division").length}
      Region: ${diff.filter((d) => d.field === "region").length}
      District: ${diff.filter((d) => d.field === "district").length}

    Before/diff preview saved to:
    ${beforeFile}
  `);

  // ---------------- DRY RUN ----------------

  if (!confirm) {
    console.log(`
    Dry run only — no changes made.

    Review the CSV:
    ${beforeFile}

    Once verified, re-run with:

    CONFIRM_FIX=true npx playwright test --grep "Fix complex vs costcenter" --project=chromium
    `);

    // Mismatches exist → the check fails (the CSV above lists them)
    expect(mismatches.length,
      `${mismatches.length} cost center(s) have a hierarchy that doesn't match their complex – see ${beforeFile}. Re-run with CONFIRM_FIX=true to fix.`
    ).toBe(0);
    return;
  }

  const costcenterIds = mismatches.map((row) => row.costcenter_id);
  const idList = costcenterIds.join(",");

  // ---------------- BACKUP ----------------

  const backupTable = `wn_costcenter_backup_${runId}`;

  await queryDatabase(
    `CREATE TABLE cafemanager.${backupTable} AS
     SELECT *
     FROM cafemanager.wn_costcenter
     WHERE id IN (${idList})`,
    db
  );

  console.log(
    `Backup complete: cafemanager.${backupTable} (${costcenterIds.length} row(s))`
  );

  // ---------------- UPDATE ----------------

  await queryDatabase(UPDATE_QUERY, db);

  console.log("Hierarchy update completed.");

  // ---------------- VERIFY ----------------

  const remaining = await queryDatabase(MISMATCH_QUERY, db);

  const after = await queryDatabase(
    `SELECT
        c.team_name AS complex_name,
        cc.team_name AS costcenter_name,
        cc.id AS costcenter_id,

        c.sector_name AS complex_sector,
        cc.sector_name AS costcenter_sector,
        cs.team_description  AS complex_sector_desc,
        ccs.team_description AS costcenter_sector_desc,

        c.division_name AS complex_division,
        cc.division_name AS costcenter_division,

        c.region_name AS complex_region,
        cc.region_name AS costcenter_region,

        c.district_name AS complex_district,
        cc.district_name AS costcenter_district

     FROM cafemanager.wn_complex c
     JOIN cafemanager.wn_costcenter cc
       ON c.team_name = cc.complex_name
     LEFT JOIN cafemanager.wn_sector cs  ON cs.team_name  = c.sector_name
     LEFT JOIN cafemanager.wn_sector ccs ON ccs.team_name = cc.sector_name

     WHERE cc.id IN (${idList})

     ORDER BY
        c.team_name,
        cc.team_name`,
    db
  );

  const afterFile = save(`hierarchy_after_${runId}.csv`, csv(after));

  console.log(`
    After-state saved to:
    ${afterFile}

    Compare against:
    ${beforeFile}
  `);

  // ---------------- FINAL RESULT ----------------

  if (remaining.length > 0) {
    console.log(`
    ❌ ${remaining.length} mismatch(es) still remain after update.

    Remaining complexes by sector:
${sectorSummary(remaining)}

    Backup available at:
    cafemanager.${backupTable}

    Investigate before re-running.
    `);

    expect(remaining.length,
      `${remaining.length} hierarchy mismatch(es) still remain after the update – backup: cafemanager.${backupTable}`
    ).toBe(0);
    return;
  }

  console.log(`
    ✅ Update applied successfully.
    ✅ All hierarchy mismatches resolved.

    Backup:
    cafemanager.${backupTable}
  `);
});