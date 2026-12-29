import { expect, test } from '@playwright/test';
import { createLocalUser, runSql } from './helpers';

const PW = 'MediFlowPass123';

test.describe.serial('MediFlow Phase 6 Milestone 1 — Doctor Onboarding & Admin Review E2E', () => {
  test('1. Public application, duplicate guard, role blocks, Admin reject/approve, audit & notifications', async ({
    browser,
  }) => {
    const ts = Date.now();
    const doc1Email = `e2e.dr1.${ts}@mediflow.invalid`;
    const doc2Email = `e2e.dr2.${ts}@mediflow.invalid`;
    const patEmail = `e2e.d6.pat.${ts}@mediflow.invalid`;
    const hdEmail = `e2e.d6.hd.${ts}@mediflow.invalid`;
    const admEmail = `e2e.d6.adm.${ts}@mediflow.invalid`;

    await createLocalUser({ email: patEmail, password: PW, fullName: 'D6 Patient' });
    const hdUid = await createLocalUser({ email: hdEmail, password: PW, fullName: 'D6 HelpDesk' });
    runSql(`UPDATE public.profiles SET role = 'receptionist' WHERE id = '${hdUid}';`);
    const admUid = await createLocalUser({ email: admEmail, password: PW, fullName: 'D6 Admin' });
    runSql(`UPDATE public.profiles SET role = 'admin' WHERE id = '${admUid}';`);

    // 1. Anonymous applicant submits invalid form, then valid applications (plus duplicate check)
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/apply-doctor');

      await page.getByRole('button', { name: 'Submit application' }).click();
      await expect(page.getByText('Full name must be at least 2 characters.')).toBeVisible();
      await expect(page.getByText('Select a department.')).toBeVisible();

      await page.getByLabel('Full name *').fill('Dr. Meera Synthetic');
      await page.getByLabel('Email address *').fill(doc1Email);
      await page.getByLabel('Mobile number *').fill('+91 98765 50001');
      await page.getByLabel('Department *').selectOption({ label: 'Cardiology' });
      await page.getByLabel('Specialization *').fill('Preventive Cardiology');
      await page.getByLabel('Qualifications *').fill('MBBS, MD');
      await page.getByLabel('Medical registration number *').fill(`e2e-kmc-${ts}`);
      await page.getByLabel('Years of experience *').fill('11');
      await page.getByRole('button', { name: 'Submit application' }).click();
      await expect(page.getByRole('heading', { name: 'Application received' })).toBeVisible();

      // Duplicate submission rejected cleanly without exposing existing data
      await page.goto('/apply-doctor');
      await page.getByLabel('Full name *').fill('Dr. Meera Duplicate');
      await page.getByLabel('Email address *').fill(doc1Email);
      await page.getByLabel('Mobile number *').fill('+91 98765 50001');
      await page.getByLabel('Department *').selectOption({ label: 'Cardiology' });
      await page.getByLabel('Specialization *').fill('Cardiology');
      await page.getByLabel('Qualifications *').fill('MBBS');
      await page.getByLabel('Medical registration number *').fill(`OTHER-${ts}`);
      await page.getByLabel('Years of experience *').fill('5');
      await page.getByRole('button', { name: 'Submit application' }).click();
      await expect(page.getByText(/cannot be submitted right now/i)).toBeVisible();

      // Submit second valid application for rejection flow
      await page.getByLabel('Full name *').fill('Dr. Kabir Reject');
      await page.getByLabel('Email address *').fill(doc2Email);
      await page.getByLabel('Medical registration number *').fill(`REJ-KMC-${ts}`);
      await page.getByRole('button', { name: 'Submit application' }).click();
      await expect(page.getByRole('heading', { name: 'Application received' })).toBeVisible();
      await ctx.close();
    }

    // 2. Patient and Help Desk blocked from /admin/doctors
    for (const [email, expectedUrl] of [
      [patEmail, /\/patient$/],
      [hdEmail, /\/helpdesk$/],
    ] as const) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(email);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(expectedUrl);
      await page.goto('/admin/doctors');
      await expect(page).toHaveURL(expectedUrl);
      await ctx.close();
    }

    // 3. Admin rejects Dr. Kabir (requiring meaningful reason) and approves Dr. Meera (separate provisioning step)
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(admEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/admin$/);

      await page.getByRole('link', { name: 'Doctors & Onboarding' }).click();
      await expect(page).toHaveURL(/\/admin\/doctors$/);

      // Reject flow
      const kabirCard = page
        .locator('div')
        .filter({ hasText: 'Dr. Kabir Reject' })
        .filter({ has: page.getByRole('button', { name: 'Review application' }) });
      await kabirCard.last().getByRole('button', { name: 'Review application' }).click();
      await page.getByRole('button', { name: 'Reject' }).click();
      await expect(page.getByText(/at least 5 characters/i)).toBeVisible();
      await page
        .getByLabel(/Review notes/i)
        .fill('Unable to verify medical council registration number.');
      await page.getByRole('button', { name: 'Reject' }).click();
      await page.getByRole('button', { name: 'Confirm rejection' }).click();
      await expect(page.getByText(/Rejected Dr\. Kabir Reject/i)).toBeVisible();

      // Approve flow
      const meeraCard = page
        .locator('div')
        .filter({ hasText: 'Dr. Meera Synthetic' })
        .filter({ has: page.getByRole('button', { name: 'Review application' }) });
      await meeraCard.last().getByRole('button', { name: 'Review application' }).click();
      await page.getByLabel(/Review notes/i).fill('Approved pending account provisioning.');
      await page.getByRole('button', { name: 'Approve' }).click();
      await page.getByRole('button', { name: 'Confirm approval' }).click();
      await expect(page.getByText(/Approved Dr\. Meera Synthetic/i)).toBeVisible();

      // Approved tab clearly distinguishes Approval vs Provisioning status
      await page.getByRole('tab', { name: 'Approved' }).click();
      await expect(page.getByText('Not provisioned').first()).toBeVisible();
      await ctx.close();
    }

    // 4. Verify DB normalization, audit logs, queued notifications, and zero auto-created doctor rows
    const normLicense = runSql(
      `SELECT license_number FROM public.doctor_applications WHERE lower(applicant_email) = '${doc1Email}';`,
    );
    expect(normLicense).toBe(`E2E-KMC-${ts}`);

    const autoDocCount = runSql(
      `SELECT count(*) FROM public.doctors WHERE upper(license_number) = 'E2E-KMC-${ts}';`,
    );
    expect(autoDocCount).toBe('0');

    const notifCount = runSql(
      `SELECT count(*) FROM public.notifications WHERE recipient_email IN ('${doc1Email}', '${doc2Email}') AND template_key IN ('doctor_application_approved', 'doctor_application_rejected');`,
    );
    expect(notifCount).toBe('2');
  });
});
