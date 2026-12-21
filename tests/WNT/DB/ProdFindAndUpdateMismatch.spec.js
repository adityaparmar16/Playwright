import { test, expect } from "@playwright/test";
import { queryDatabase } from "../../../utils/db.js";
import { csv, save } from "../../../utils/dbReport.js";

/**
 * Finds tablet profiles whose campus_id (C-*) doesn't match their kitchen's complex_id.
 *
 * Dry run by default — only finds and saves a CSV:
 *   npx playwright test ProdFindAndUpdateMismatch --project=chromium
 *
 * To also fix them (updates prod):
 *   CONFIRM_FIX=true npx playwright test ProdFindAndUpdateMismatch --project=chromium
 *
 * Result:
 *   PASS – no mismatches found (or, with CONFIRM_FIX=true, all of them fixed)
 *   FAIL – mismatches found in a dry run, or some still remain after the fix
 *
 * (Replaces ProdFindOnlyMismatch.spec.js, which was this script's find step on its own.)
 */

const q = `
SELECT tp.id,tp.kitchen_id,tp.campus_id,k.complex_id,tp.created_at
FROM cafemanager.ot_tablet_profile tp
JOIN cafemanager.ot_kitchen k ON tp.kitchen_id=k.id
WHERE tp.campus_id LIKE 'C-%'
AND k.complex_id LIKE 'C-%'
AND NOT(tp.campus_id<=>k.complex_id)
ORDER BY tp.kitchen_id,tp.created_at DESC
`;


test("Fix C-* mismatches", async ({}, testInfo) => {

  const read = testInfo.project.metadata?.dbproduction,
        write = testInfo.project.metadata?.dbproductionWrite || read,
        confirm = process.env.CONFIRM_FIX === "true",
        t = Date.now();

  const before = await queryDatabase(q, read);

  const beforeFile = save(`mismatches_before_${t}.csv`, csv(before));

  console.log(`
    Mismatches: ${before.length}
    Kitchens: ${[...new Set(before.map(x => x.kitchen_id))].join(",") || "None"}
    CSV: ${beforeFile}
  `);

  if (!before.length) return console.log("No mismatches");

  if (!confirm) {
    console.log(`
    Dry run only — no changes made.
    Review the CSV, then re-run with CONFIRM_FIX=true to update.
    `);
    // Mismatches exist → the check fails (the CSV above lists them)
    expect(before.length,
      `${before.length} tablet profile(s) have a campus_id that doesn't match their kitchen's complex_id – see ${beforeFile}. Re-run with CONFIRM_FIX=true to fix.`
    ).toBe(0);
    return;
  }

  await queryDatabase(`
    UPDATE cafemanager.ot_tablet_profile tp
    JOIN cafemanager.ot_kitchen k ON tp.kitchen_id=k.id
    SET tp.campus_id=k.complex_id,
        tp.app_date=DATE_ADD(NOW(),INTERVAL 48 HOUR)
    WHERE tp.campus_id LIKE 'C-%'
    AND k.complex_id LIKE 'C-%'
    AND NOT(tp.campus_id<=>k.complex_id)
  `, write);

  const after = await queryDatabase(q, read);

  const afterFile = save(`mismatches_after_${t}.csv`, csv(after));

  console.log(`
    Before: ${before.length}
    After: ${after.length}
    Fixed: ${before.length - after.length}
  `);

  // The fix must leave no mismatches behind
  expect(after.length,
    `${after.length} mismatch(es) still remain after the update – see ${afterFile}`
  ).toBe(0);
});
