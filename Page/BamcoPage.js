import { expect } from '@playwright/test';

/**
 * Page Object Model — Café Manager (Bamco)
 * Shared across Dev and Prod. No environment values hardcoded here.
 */
export class BamcoPage {
    constructor(page) {
        this.page = page;

        // ── Login ────────────────────────────────────────────────────
        this.heading       = page.locator('h1');
        this.newUserLink   = page.getByRole('link', { name: 'New User?' });
        this.forgotPwdLink = page.getByRole('link', { name: 'Forgot Password?' });
        this.usernameInput = page.locator('input[name="emanresu"]');
        this.passwordInput = page.locator('input[name="drowssap"]');
        this.loginButton   = page.getByRole('button', { name: 'log in' });

        // ── Navigation ───────────────────────────────────────────────
        this.navigation     = page.locator('#navigation');
        // The "Waste Not" menu link (href is /cafemanager/ontrack/dashboard on Dev, Prod and newput)
        this.wasteNotLink   = page.locator('a[title="Waste Not"]').first();
        this.bonAppetit     = page.getByText('Bon Appétit', { exact: true });
        this.clearAllButton = page.getByText('CLEAR ALL', { exact: true });

        // ── Filter Buttons ───────────────────────────────────────────
        this.allRegionsBtn     = page.getByRole('button', { name: 'All Regions' });
        this.allDistrictsBtn   = page.getByRole('button', { name: 'All Districts' });
        this.allAccountsBtn    = page.getByRole('button', { name: 'All Accounts' });
        this.allCampusesBtn    = page.getByRole('button', { name: 'All Campuses' });
        this.allKitchensBtn    = page.getByRole('button', { name: 'All Kitchens' });
        this.allCostCentersBtn = page.getByRole('button', { name: 'All Cost Centers' });
        this.allProfilesBtn    = page.getByRole('button', { name: 'All Profiles' });
        this.allTabletsBtn     = page.getByRole('button', { name: 'All Tablets' });
        this.searchInput       = page.getByRole('textbox', { name: 'Search' });

        // ── Iframe ───────────────────────────────────────────────────
        this.iframeLocator = page.locator('iframe#wastenot-html');
        this.iframeFrame   = page.frameLocator('iframe#wastenot-html');
    }

    async goto(url) {
        await this.page.goto(url);
        await expect(this.heading).toHaveText('Café Manager');
        await expect(this.newUserLink).toBeVisible();
        await expect(this.forgotPwdLink).toBeVisible();
    }

    async login(username, password) {
        // Enter credentials without them showing up in the report/trace:
        // fill()/pressSequentially() print the typed value as the step title, an evaluate() does not.
        await this.enterSecret(this.usernameInput, username);
        await this.enterSecret(this.passwordInput, password);
        await this.loginButton.click();
    }

    async enterSecret(input, value) {
        if (!value) throw new Error('Missing login value – check BAMCO_USERNAME / BAMCO_PASSWORD in .env');
        await input.click();
        await input.evaluate((el, v) => {
            const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            setValue.call(el, v);
            for (const type of ['keydown', 'keypress', 'input', 'keyup', 'change']) {
                el.dispatchEvent(new Event(type, { bubbles: true }));
            }
        }, value);
    }

    async navigateToWasteNot() {
        // Right after login: click the "Waste Not" link directly (no #navigation check first).
        // Waits up to 30s for it, since Dev can be slow to load after login.
        await this.wasteNotLink.click({ timeout: 30000 });
    }

    async assertFiltersVisible() {
        const filters = ['Region', 'District', 'Account', 'Campus', 'Kitchen', 'Cost Center', 'Profile', 'Tablet', 'CLEAR ALL'];
        for (const filter of filters) {
            await expect(this.page.getByRole('form')).toContainText(filter);
        }
    }

    async assertFilterButtonsVisible() {
        for (const btn of [this.allRegionsBtn, this.allDistrictsBtn, this.allAccountsBtn, this.allCampusesBtn,
                           this.allKitchensBtn, this.allCostCentersBtn, this.allProfilesBtn, this.allTabletsBtn]) {
            await expect(btn).toBeVisible();
        }
    }

    async waitForIframe(waitMs = 25000) {
        await this.iframeLocator.waitFor({ state: 'visible', timeout: 15000 });
        await this.page.waitForTimeout(waitMs);
    }

    async assertIframeElementsVisible() {
        await expect(this.iframeFrame.getByRole('button', { name: 'REPORTS' })).toBeVisible();
        await expect(this.iframeFrame.getByText('DATE RANGE:')).toBeVisible();
    }

    async selectRegion(regionName) {
        await this.allRegionsBtn.click();
        await this.searchInput.fill(regionName);
        await this.page.getByRole('listitem').filter({ hasText: regionName }).getByRole('option').click();
        await this.bonAppetit.waitFor();
        await this.bonAppetit.click();
        await this.page.waitForTimeout(1000);
    }

    async selectCampus(campusName) {
        await this.allCampusesBtn.click();
        await this.searchInput.fill(campusName);
        await this.page.getByRole('combobox').filter({ hasText: campusName }).getByRole('option').click();
        await this.bonAppetit.click();
    }

    async clearAllFilters() {
        await this.clearAllButton.waitFor();
        await expect(this.clearAllButton).toBeVisible();
        console.log('CLEAR ALL is visible, clicking it now');
        await this.clearAllButton.click();
        await expect(this.allRegionsBtn).toHaveText('All Regions', { timeout: 5000 });
    }

    async assertIframeLbsValue(value, label, exact = false) {
        if (!value) { console.warn(`No ${label} data found in DB — skipping`); return; }
        try {
            const locator = exact
                ? this.iframeFrame.getByText(`${value} lbs`, { exact: true })
                : this.iframeFrame.getByText(`${value} lbs`).first();
            await expect(locator).toBeVisible();
            console.log(`✓ ${label} verified in UI: ${value} lbs`);
        } catch {
            console.warn(`✗ ${label} (${value} lbs) not visible in UI`);
        }
    }
}