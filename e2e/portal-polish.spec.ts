import { expect, test } from '@playwright/test';
import { createLocalUser, runSql } from './helpers';

const PW = 'MediFlowPass123';

test.describe.serial('MediFlow Phase 9 — Patient & Doctor Portal Polish E2E', () => {
  test('Patient dashboard live summary, responsive layout, and mobile drawer keyboard focus', async ({
    browser,
  }) => {
    const ts = Date.now();
    const patEmail = `e2e.p9.pat.${ts}@mediflow.invalid`;
    await createLocalUser({ email: patEmail, password: PW, fullName: 'P9 Polish Patient' });

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    await page.goto('/auth/login');
    await page.getByLabel('Email address').fill(patEmail);
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/patient$/);

    // Zero stale "not connected yet" appointment copy
    await expect(page.getByText(/Upcoming Appointments \(0\)/i)).toBeVisible();
    await expect(page.getByText(/No appointment booking features are connected yet/i)).toHaveCount(
      0,
    );
    await expect(page.getByRole('link', { name: 'Book an appointment' })).toBeVisible();

    // Desktop overflow check
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(desktopOverflow).toBe(false);

    // Tablet viewport check
    await page.setViewportSize({ width: 768, height: 1024 });
    const tabletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(tabletOverflow).toBe(false);

    // Mobile viewport + drawer Escape focus restore check
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(mobileOverflow).toBe(false);

    const openMenu = page.getByRole('button', { name: 'Open portal menu' });
    await openMenu.click();
    await expect(
      page.getByRole('dialog', { name: 'Patient Portal navigation menu' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Patient Portal navigation menu' })).toBeHidden();
    await expect(openMenu).toBeFocused();

    await ctx.close();
  });

  test('Doctor dashboard Today snapshot, filter tabs, Details dialog, and no-show confirmation', async ({
    browser,
  }) => {
    const ts = Date.now();
    const deptId = runSql(
      `SELECT id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;`,
    );
    const docEmail = `e2e.p9.doc.${ts}@mediflow.invalid`;
    const patEmail = `e2e.p9.p2.${ts}@mediflow.invalid`;

    const docUid = await createLocalUser({ email: docEmail, password: PW, fullName: 'Dr. P9 E2E' });
    runSql(`UPDATE public.profiles SET role = 'doctor' WHERE id = '${docUid}';`);
    const docId = runSql(
      `INSERT INTO public.doctors (profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
       VALUES ('${docUid}', '${deptId}', 'General Medicine', 'MBBS, MD', 'LIC-P9-${ts}', ARRAY[30], 10) RETURNING id;`,
    ).split('\n')[0]!;

    const patUid = await createLocalUser({ email: patEmail, password: PW, fullName: 'P9 Pat Two' });
    const patId = runSql(
      `SELECT p.id FROM public.patients p JOIN public.patient_account_access a ON a.patient_id = p.id WHERE a.profile_id = '${patUid}' AND a.is_primary = true LIMIT 1;`,
    );

    // Seed a confirmed appointment 2 hours from now (always future IST)
    runSql(
      `INSERT INTO public.appointments (patient_id, doctor_id, department_id, slot_start, slot_end, duration_minutes, buffer_minutes_snapshot, blocked_range, status, booking_source, booked_by)
       VALUES ('${patId}', '${docId}', '${deptId}', date_trunc('hour', now()) + interval '2 hours', date_trunc('hour', now()) + interval '2 hours 30 minutes', 30, 10, tstzrange(date_trunc('hour', now()) + interval '2 hours', date_trunc('hour', now()) + interval '2 hours 40 minutes', '[)'), 'confirmed', 'patient_portal', '${patUid}');`,
    );

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    await page.goto('/auth/login');
    await page.getByLabel('Email address').fill(docEmail);
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/doctor$/);

    await expect(page.getByText("Today's Assigned Consultations")).toBeVisible();
    await page.getByRole('link', { name: 'Open queue' }).click();
    await expect(page).toHaveURL(/\/doctor\/appointments$/);

    // Filter tabs exist
    await expect(page.getByRole('tab', { name: /Today/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Active Queue/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /History/i })).toBeVisible();

    // Details dialog
    await page.getByRole('button', { name: 'Details' }).first().click();
    await expect(page.getByText('Immutable Event History')).toBeVisible();
    await page.keyboard.press('Escape');

    // No-show confirmation dialog (prevents accidental irreversible click)
    await page.getByRole('button', { name: 'Mark no-show' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText(/as no-show\?/i)).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await ctx.close();
  });
});
