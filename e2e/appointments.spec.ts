import { expect, test } from '@playwright/test';
import { createLocalUser, runSql } from './helpers';

const PW = 'MediFlowPass123';

function nextOpenDate(): { iso: string; dow: number } {
  const d = new Date();
  d.setDate(d.getDate() + 3);
  if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return { iso: d.toISOString().slice(0, 10), dow: d.getDay() };
}

test.describe.serial('MediFlow Phase 7 — Appointment Management E2E', () => {
  test('1. Patient books, views details, Help Desk checks in, Doctor completes', async ({
    browser,
  }) => {
    const ts = Date.now();
    const { iso, dow } = nextOpenDate();
    const deptId = runSql(
      `SELECT id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;`,
    );

    const docEmail = `e2e.p7.doc.${ts}@mediflow.invalid`;
    const patEmail = `e2e.p7.pat.${ts}@mediflow.invalid`;
    const hdEmail = `e2e.p7.hd.${ts}@mediflow.invalid`;
    const license = `SECRET-P7-LIC-${ts}`;

    const docUid = await createLocalUser({ email: docEmail, password: PW, fullName: 'Dr. P7 E2E' });
    runSql(`UPDATE public.profiles SET role = 'doctor' WHERE id = '${docUid}';`);
    const docId = runSql(
      `INSERT INTO public.doctors (profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
       VALUES ('${docUid}', '${deptId}', 'General Medicine', 'MBBS, MD', '${license}', ARRAY[30], 10) RETURNING id;`,
    ).split('\n')[0]!;
    runSql(
      `INSERT INTO public.doctor_schedules (doctor_id, day_of_week, start_time, end_time) VALUES ('${docId}', ${dow}, '09:00', '18:00');`,
    );

    await createLocalUser({ email: patEmail, password: PW, fullName: 'P7 Patient E2E' });
    const hdUid = await createLocalUser({ email: hdEmail, password: PW, fullName: 'P7 HelpDesk' });
    runSql(`UPDATE public.profiles SET role = 'receptionist' WHERE id = '${hdUid}';`);

    // 1. Patient browses active doctor (no license_number leaked), books slot, views timeline, blocked from staff routes
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(patEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/patient$/);

      await page.goto('/doctor/appointments');
      await expect(page).toHaveURL(/\/patient$/);
      await page.goto('/helpdesk/appointments');
      await expect(page).toHaveURL(/\/patient$/);

      await page.getByRole('link', { name: 'Appointments' }).click();
      await expect(page).toHaveURL(/\/patient\/appointments$/);
      await expect(page.getByText(license)).toHaveCount(0);

      await page.getByRole('button', { name: /Dr\. P7 E2E/i }).click();
      await page.getByLabel('Appointment date').fill(iso);
      await page.getByRole('button', { name: /10:00/i }).first().click();
      await page.getByRole('button', { name: 'Confirm booking' }).click();
      await expect(page.getByText(/is confirmed automatically/i)).toBeVisible();

      await page.getByRole('button', { name: 'Details' }).first().click();
      await expect(page.getByText('Immutable Event History')).toBeVisible();
      await ctx.close();
    }

    // 2. Help Desk manually checks in patient
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(hdEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/helpdesk$/);

      await page.getByRole('link', { name: 'Appointments' }).click();
      await expect(page).toHaveURL(/\/helpdesk\/appointments$/);
      await page.getByRole('button', { name: 'Check in' }).first().click();
      await expect(page.getByText(/Checked in APT-/i)).toBeVisible();
      await ctx.close();
    }

    // 3. Doctor manually starts consultation & marks completed
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(docEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/doctor$/);

      await page.getByRole('link', { name: 'Consultations' }).click();
      await expect(page).toHaveURL(/\/doctor\/appointments$/);
      await page.getByRole('button', { name: 'Start consultation' }).first().click();
      await expect(page.getByText('In consultation', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Mark completed' }).first().click();
      await expect(page.getByText(/updated to Completed/i)).toBeVisible();
      await page.getByRole('tab', { name: /History/i }).click();
      await expect(page.getByText('Completed', { exact: true }).first()).toBeVisible();
      await ctx.close();
    }
  });
});
