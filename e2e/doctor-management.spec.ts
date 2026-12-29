import { expect, test } from '@playwright/test';
import { createLocalUser, runSql } from './helpers';

const PW = 'MediFlowPass123';

test.describe.serial('MediFlow Phase 6 Milestone 2 — Doctor Profile, Schedule & Leave E2E', () => {
  test('1. Doctor edits profile, requests credential change, configures split schedule & leave; Admin approves', async ({
    browser,
  }) => {
    const ts = Date.now();
    const deptId = runSql(
      `SELECT id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;`,
    );
    const docEmail = `e2e.m26.doc.${ts}@mediflow.invalid`;
    const patEmail = `e2e.m26.pat.${ts}@mediflow.invalid`;
    const hdEmail = `e2e.m26.hd.${ts}@mediflow.invalid`;
    const admEmail = `e2e.m26.adm.${ts}@mediflow.invalid`;

    const docUid = await createLocalUser({
      email: docEmail,
      password: PW,
      fullName: 'Dr. Kavya M26',
    });
    runSql(`UPDATE public.profiles SET role = 'doctor' WHERE id = '${docUid}';`);
    runSql(
      `INSERT INTO public.doctors (profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
       VALUES ('${docUid}', '${deptId}', 'General Medicine', 'MBBS', 'E2E-M26-${ts}', ARRAY[15,30], 10);`,
    );

    await createLocalUser({ email: patEmail, password: PW, fullName: 'M26 Patient' });
    const hdUid = await createLocalUser({ email: hdEmail, password: PW, fullName: 'M26 HelpDesk' });
    runSql(`UPDATE public.profiles SET role = 'receptionist' WHERE id = '${hdUid}';`);
    const admUid = await createLocalUser({ email: admEmail, password: PW, fullName: 'M26 Admin' });
    runSql(`UPDATE public.profiles SET role = 'admin' WHERE id = '${admUid}';`);

    // 1. Patient & Help Desk blocked from Doctor management and Admin operations
    for (const [email, expected] of [
      [patEmail, /\/patient$/],
      [hdEmail, /\/helpdesk$/],
    ] as const) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(email);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(expected);
      await page.goto('/doctor/profile');
      await expect(page).toHaveURL(expected);
      await page.goto('/doctor/schedule');
      await expect(page).toHaveURL(expected);
      await page.goto('/admin/doctor-operations');
      await expect(page).toHaveURL(expected);
      await ctx.close();
    }

    // 2. Doctor edits profile, submits credential change, adds split schedule (break), submits leave
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(docEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/doctor$/);
      await expect(page.getByRole('heading', { name: 'Dr. Kavya M26' })).toBeVisible();

      await page.getByRole('link', { name: 'Profile & Credentials' }).click();
      await expect(page).toHaveURL(/\/doctor\/profile$/);
      await page.getByLabel('Contact phone *').fill('+91 98765 60001');
      await page.getByLabel('Professional bio').fill('Internal medicine specialist.');
      await page.getByRole('button', { name: '60 minutes' }).click();
      await page.getByRole('button', { name: 'Save profile details' }).click();
      await expect(
        page.getByText(/profile details and appointment durations have been updated/i),
      ).toBeVisible();

      // Sensitive credential change request
      await page.getByLabel('New qualifications').fill('MBBS, MD');
      await page.getByLabel('Reason for change *').fill('Completed postgraduate MD degree.');
      await page.getByRole('button', { name: 'Submit credential request' }).click();
      await page.getByRole('button', { name: 'Confirm & submit' }).click();
      await expect(page.getByText(/Credential change request submitted/i)).toBeVisible();

      // Schedule & Leave
      await page.getByRole('link', { name: 'Schedule & Leave' }).click();
      await expect(page).toHaveURL(/\/doctor\/schedule$/);
      await page.getByRole('button', { name: 'Add window' }).click();
      await expect(page.getByText('Schedule window added')).toBeVisible();
      await page.getByLabel('Start time').fill('14:00');
      await page.getByLabel('End time').fill('18:00');
      await page.getByRole('button', { name: 'Add window' }).click();
      await expect(page.getByText('14:00 – 18:00')).toBeVisible();

      // Inline edit existing schedule window (14:00–18:00 -> 14:30–18:00)
      const afternoonRow = page.locator('li').filter({ hasText: '14:00 – 18:00' });
      await afternoonRow.getByRole('button', { name: 'Edit' }).click();
      await page.getByLabel('Edit start time').fill('14:30');
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText('Schedule window updated safely.')).toBeVisible();
      await expect(page.getByText('14:30 – 18:00')).toBeVisible();

      // Submit future leave
      await page.getByLabel('Start date & time *').fill('2027-02-10T09:00');
      await page.getByLabel('End date & time *').fill('2027-02-10T18:00');
      await page.getByLabel('Reason / description (optional)').fill('Annual medical conference');
      await page.getByRole('button', { name: 'Submit unavailability' }).click();
      await expect(page.getByText(/Leave recorded/i)).toBeVisible();
      await ctx.close();
    }

    // 3. Admin approves credential change request and verifies Schedules & Leave tab
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(admEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/admin$/);

      await page.getByRole('link', { name: 'Doctor Operations' }).click();
      await expect(page).toHaveURL(/\/admin\/doctor-operations$/);
      await page.getByRole('button', { name: 'Review request' }).click();
      await page.getByLabel(/Review comment/i).fill('Verified MD certificate.');
      await page.getByRole('button', { name: 'Approve' }).click();
      await page.getByRole('button', { name: 'Confirm decision' }).click();
      await expect(page.getByText(/Credential change request approved/i)).toBeVisible();

      await page.getByRole('tab', { name: 'Schedules & Leave' }).click();
      await expect(page.getByText('Annual medical conference')).toBeVisible();
      await ctx.close();
    }

    const updatedQual = runSql(
      `SELECT qualifications FROM public.doctors WHERE profile_id = '${docUid}';`,
    );
    expect(updatedQual).toBe('MBBS, MD');
  });
});
