import { expect, test } from '@playwright/test';
import { createLocalUser, runSql } from './helpers';

const PW = 'MediFlowPass123';

test.describe.serial('MediFlow Phase 10 — Admin & Help Desk Portals E2E', () => {
  test('Help Desk lookup, no-email walk-in, duplicate guard, and Admin route isolation', async ({
    browser,
  }) => {
    const ts = Date.now();
    const hdEmail = `e2e.p10.hd.${ts}@mediflow.invalid`;
    const hdUid = await createLocalUser({ email: hdEmail, password: PW, fullName: 'P10 HelpDesk' });
    runSql(`UPDATE public.profiles SET role = 'receptionist' WHERE id = '${hdUid}';`);

    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto('/auth/login');
    await page.getByLabel('Email address').fill(hdEmail);
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/helpdesk$/);

    // Live dashboard stat cards visible
    await expect(page.getByText("Today's Appointments")).toBeVisible();

    // Admin-only routes must redirect Help Desk back to /helpdesk
    await page.goto('/admin/settings');
    await expect(page).toHaveURL(/\/helpdesk$/);
    await page.goto('/admin/audit-logs');
    await expect(page).toHaveURL(/\/helpdesk$/);
    await page.goto('/admin/notifications');
    await expect(page).toHaveURL(/\/helpdesk$/);

    // Register walk-in without email
    await page.getByRole('link', { name: 'Patient Lookup' }).click();
    await expect(page).toHaveURL(/\/helpdesk\/lookup$/);

    await page.getByRole('button', { name: 'Register walk-in' }).click();
    await page.getByLabel('Full legal name *').fill(`Walkin P10 ${ts}`);
    await page.getByLabel('Date of birth *').fill('1989-04-12');
    await page.getByLabel('Mobile number *').fill(`98765${String(ts).slice(-5)}`);
    await page.getByRole('button', { name: 'Register patient' }).click();

    await expect(page.getByText(/Registered walk-in patient/i)).toBeVisible();
    await expect(page.getByText('Walk-in (no email)')).toBeVisible();

    // Duplicate registration blocked
    await page.getByRole('button', { name: 'Register walk-in' }).click();
    await page.getByLabel('Full legal name *').fill(`Walkin P10 ${ts}`);
    await page.getByLabel('Date of birth *').fill('1989-04-12');
    await page.getByLabel('Mobile number *').fill(`98765${String(ts).slice(-5)}`);
    await page.getByRole('button', { name: 'Register patient' }).click();
    await expect(page.getByText(/already exists/i)).toBeVisible();

    await ctx.close();
  });

  test('Admin dashboard, notifications monitor, audit logs, and hospital settings update', async ({
    browser,
  }) => {
    const ts = Date.now();
    const admEmail = `e2e.p10.adm.${ts}@mediflow.invalid`;
    const admUid = await createLocalUser({ email: admEmail, password: PW, fullName: 'P10 Admin' });
    runSql(`UPDATE public.profiles SET role = 'admin' WHERE id = '${admUid}';`);

    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto('/auth/login');
    await page.getByLabel('Email address').fill(admEmail);
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await expect(page.getByText('Active Patients')).toBeVisible();
    await expect(page.getByText('Pending Reviews')).toBeVisible();

    // Notifications monitor
    await page.getByRole('link', { name: 'Notifications' }).click();
    await expect(page).toHaveURL(/\/admin\/notifications$/);
    await expect(page.getByRole('heading', { name: 'Notification Health' })).toBeVisible();

    // Hospital settings update with confirmation dialog
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/admin\/settings$/);
    await page.getByLabel('Max booking horizon (days)').fill('35');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm changes' }).click();
    await expect(page.getByText(/updated and recorded in the audit log/i)).toBeVisible();

    // Verify audit log viewer displays hospital_settings.updated (read-only)
    await page.getByRole('link', { name: 'Audit Logs' }).click();
    await expect(page).toHaveURL(/\/admin\/audit-logs$/);
    await page.getByLabel('Action contains').fill('hospital_settings.updated');
    await expect(page.getByText('hospital_settings.updated').first()).toBeVisible();

    await ctx.close();
  });
});
