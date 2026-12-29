import { test } from '@playwright/test';
import dotenv from 'dotenv';
dotenv.config();

import { LoginPage, DashboardPage, ReportsPage, getDashboardDateRanges, getEntityUnitId, getEntityUnitIdByNumber, fetchDashboardMetrics } from '../../../Page/GlobalPage.js';
import { testData } from '../../../utils/testData.js';

const EMAIL_ID  = testData.reportEmail;
const SCHEDULES = testData.schedules;

// Unit by name only – e.g. "abbb"
const UNIT_NAME = testData.unitName('DEV', 'GLOBALADMIN', 'abbb');

// Unit by name + number – the UI shows "Unit one (323)", the DB stores the name and the number separately
const ID_NUMBER      = Number(testData.get('WNG_DEV_UNIT_NUMBER', 323));
const UNIT_NAME_FULL = `${testData.get('WNG_DEV_UNIT_NAME_UI', 'Unit one')} (${ID_NUMBER})`;
const UNIT_NAME_DB   = testData.get('WNG_DEV_UNIT_NAME_DB', 'Unit One');

const CASES = [
  {
    title    : 'Unit Name',
    uiUnit   : UNIT_NAME,
    getUnitId: (dbConfig) => getEntityUnitId(UNIT_NAME, dbConfig),
  },
  {
    title    : 'Unit Name + Number',
    uiUnit   : UNIT_NAME_FULL,
    getUnitId: (dbConfig) => getEntityUnitIdByNumber(UNIT_NAME_DB, ID_NUMBER, dbConfig),
  },
];

test.describe('Dashboard Validation – Global Admin', () => {
  let dbConfig;

  test.beforeEach(async ({ page }, testInfo) => {
    dbConfig = { ...testInfo.config.metadata.globaldev, database: testData.wngDbName };
    console.log('DB config set to dev (wastenotglobal)');

    const loginPage = new LoginPage(page);
    await loginPage.goto(process.env.GLOBAL_DEV_URL);
    await loginPage.assertPageLoaded();
    await loginPage.login(process.env.GD_ADMIN_USERNAME, process.env.GD_ADMIN_PASSWORD);
  });

  for (const c of CASES) {
    test(`Validate Dashboard DB vs UI (${c.title})`, async ({ page }) => {
      const dashboard = new DashboardPage(page);
      const reports   = new ReportsPage(page);

      console.log(`Unit: ${c.uiUnit}`);
      await dashboard.navigateToDashboard({ isGlobalAdmin: true });
      await dashboard.selectUnit(c.uiUnit);
      await dashboard.selectImperial();

      const entityUnitId = await c.getUnitId(dbConfig);
      const dateRanges   = getDashboardDateRanges();
      console.log(dateRanges);

      const dbValues = await fetchDashboardMetrics(entityUnitId, dateRanges, dbConfig);
      await dashboard.assertChartValues(dbValues);

      await reports.createAllSchedules(EMAIL_ID, SCHEDULES);
      await reports.sendNow(EMAIL_ID);
    });
  }
});
