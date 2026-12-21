import { test } from '@playwright/test';
import { BamcoPage } from '../../../Page/BamcoPage.js';
import { runDashboardAndIframeTest } from '../../../utils/bamcoHelpers.js';
import dotenv from 'dotenv';
dotenv.config();

// Bamco on newput-dev – same flow and login as BamcoDevPOM:
// dashboard + iframe elements, then Waste Trend (Past 6 Months / Current Month / Last Year) UI vs DB.
const CAMPUS = process.env.BAMCO_NEWPUT_CAMPUS || 'Savannah';

test.describe('Dashboard and Iframe Validation Tests — NEWPUT DEV', () => {
    let dbConfig;

    test.beforeEach(async ({ page }, testInfo) => {
        const { usingDevDb, ...db } = testInfo.config.metadata.dbnewput;
        dbConfig = { ...db, database: 'cafemanager' };
        console.log(usingDevDb
            ? 'DB config: newput-dev → Dev DB (DB_NEWPUT_* not set in .env)'
            : 'DB config: newput-dev DB (cafemanager)');

        const url = process.env.BAMCO_NEWPUT_URL;
        if (!url) throw new Error('Missing BAMCO_NEWPUT_URL in .env');

        const bamco = new BamcoPage(page);
        await bamco.goto(url);
        await bamco.login(process.env.BAMCO_USERNAME, process.env.BAMCO_PASSWORD);
    });

    test('Check Dashboard elements and Iframe elements', async ({ page }) => {
        await runDashboardAndIframeTest(page, dbConfig, {
            campusName : CAMPUS,
            iframeWait : 25000,
        });
    });
});
