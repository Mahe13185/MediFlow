import { expect, test } from '@playwright/test';
import { createLocalUser, runSql } from './helpers';

const PW = 'MediFlowPass123';

test.describe.serial('MediFlow Phase 5 Milestone 2 — Identity-Change Review E2E', () => {
  test('1. Role guards, Help Desk rejection, Admin approval, patient updates, audit & notifications', async ({
    browser,
  }) => {
    const ts = Date.now();
    const deptId = runSql(
      `SELECT id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;`,
    );

    const patEmail = `e2e.rev.pat.${ts}@mediflow.invalid`;
    const docEmail = `e2e.rev.doc.${ts}@mediflow.invalid`;
    const hdEmail = `e2e.rev.hd.${ts}@mediflow.invalid`;
    const admEmail = `e2e.rev.adm.${ts}@mediflow.invalid`;

    await createLocalUser({
      email: patEmail,
      password: PW,
      fullName: 'Rohan Original',
      dob: '1993-08-20',
      phone: '+91 98000 44444',
    });
    const docUid = await createLocalUser({
      email: docEmail,
      password: PW,
      fullName: 'Review Test Doctor',
    });
    runSql(`UPDATE public.profiles SET role = 'doctor' WHERE id = '${docUid}';`);
    runSql(
      `INSERT INTO public.doctors (profile_id, department_id, specialty, qualifications, license_number, status, accepts_bookings)
       VALUES ('${docUid}', '${deptId}', 'General Medicine', 'MBBS', 'REV-LIC-${ts}', 'active', true);`,
    );

    const hdUid = await createLocalUser({
      email: hdEmail,
      password: PW,
      fullName: 'HelpDesk Reviewer',
    });
    runSql(`UPDATE public.profiles SET role = 'receptionist' WHERE id = '${hdUid}';`);

    const admUid = await createLocalUser({
      email: admEmail,
      password: PW,
      fullName: 'Admin Reviewer',
    });
    runSql(`UPDATE public.profiles SET role = 'admin' WHERE id = '${admUid}';`);

    const patientCode = runSql(
      `SELECT patient_code FROM public.patients WHERE lower(email) = '${patEmail}';`,
    );

    // 1. Patient submits name-change and DOB-change requests, and is blocked from staff review routes
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(patEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/patient$/);

      // Patient blocked from staff review routes
      await page.goto('/admin/identity-requests');
      await expect(page).toHaveURL(/\/patient$/);
      await page.goto('/helpdesk/identity-requests');
      await expect(page).toHaveURL(/\/patient$/);

      await page.goto('/patient/profile');
      await page.getByLabel('Requested full legal name').fill('Rohan Verified');
      await page.getByLabel('Reason for change *').fill('Passport name correction');
      await page.getByRole('button', { name: 'Submit change request' }).click();
      await page.getByRole('button', { name: 'Confirm & submit' }).click();
      await expect(page.getByText(/marked Pending review/i)).toBeVisible();

      await page.getByLabel('Field to update').selectOption('date_of_birth');
      await page.getByLabel('Requested date of birth').fill('1993-08-25');
      await page.getByLabel('Reason for change *').fill('Birth certificate mismatch');
      await page.getByRole('button', { name: 'Submit change request' }).click();
      await page.getByRole('button', { name: 'Confirm & submit' }).click();
      await expect(page.getByText('1993-08-25').or(page.getByText('25 August 1993'))).toBeVisible();

      await ctx.close();
    }

    // 2. Doctor blocked from staff review pages
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(docEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/doctor$/);
      await page.goto('/admin/identity-requests');
      await expect(page).toHaveURL(/\/doctor$/);
      await page.goto('/helpdesk/identity-requests');
      await expect(page).toHaveURL(/\/doctor$/);
      await ctx.close();
    }

    // 3. Help Desk reviews pending queue, must provide comment to reject DOB request
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(hdEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/helpdesk$/);

      await page.getByRole('link', { name: 'Identity Requests' }).click();
      await expect(page).toHaveURL(/\/helpdesk\/identity-requests$/);
      await expect(page.getByText(patientCode).first()).toBeVisible();

      // Open DOB request card
      const dobCard = page
        .locator('div')
        .filter({ hasText: 'Date of birth' })
        .filter({
          has: page.getByRole('button', { name: 'Review request' }),
        });
      await dobCard.last().getByRole('button', { name: 'Review request' }).click();

      // Attempt rejection without comment -> validation error
      await page.getByRole('button', { name: 'Reject request' }).click();
      await expect(page.getByText(/at least 5 characters/i)).toBeVisible();

      // Provide meaningful comment and confirm rejection
      await page
        .getByLabel(/Review comment/i)
        .fill('Please bring original birth certificate to reception.');
      await page.getByRole('button', { name: 'Reject request' }).click();
      await expect(
        page.getByRole('heading', { name: 'Confirm identity change rejection' }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Confirm rejection' }).click();
      await expect(page.getByText(/Rejected date of birth change/i)).toBeVisible();

      // Filter Rejected tab shows the decision
      await page.getByRole('tab', { name: 'Rejected' }).click();
      await expect(page.getByText('25 August 1993')).toBeVisible();
      await ctx.close();
    }

    // 4. Admin approves name-change request
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(admEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/admin$/);

      await page.getByRole('link', { name: 'Identity Requests' }).click();
      await expect(page).toHaveURL(/\/admin\/identity-requests$/);

      const nameCard = page
        .locator('div')
        .filter({ hasText: 'Rohan Verified' })
        .filter({
          has: page.getByRole('button', { name: 'Review request' }),
        });
      await nameCard.last().getByRole('button', { name: 'Review request' }).click();
      await page.getByLabel(/Review comment/i).fill('Verified passport spelling.');
      await page.getByRole('button', { name: 'Approve request' }).click();
      await expect(
        page.getByRole('heading', { name: 'Confirm identity change approval' }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Confirm approval' }).click();
      await expect(page.getByText(/Approved full legal name change/i)).toBeVisible();
      await ctx.close();
    }

    // 5. Patient sees updated verified name, unchanged Patient ID, Approved & Rejected badges + rejection note
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(patEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/patient$/);
      await expect(page.getByRole('heading', { name: 'Welcome, Rohan Verified' })).toBeVisible();
      await expect(page.getByTestId('patient-id-value')).toHaveText(patientCode);
      await expect(page.getByText('20 August 1993')).toBeVisible();

      await page.getByRole('link', { name: 'Edit Profile' }).click();
      await expect(page.getByText('Approved').first()).toBeVisible();
      await expect(page.getByText('Rejected').first()).toBeVisible();
      await expect(
        page.getByText(/Please bring original birth certificate to reception\./i),
      ).toBeVisible();
      await ctx.close();
    }

    // 6. Verify DB notifications & audit records queued cleanly
    const notifCount = runSql(
      `SELECT count(*) FROM public.notifications WHERE recipient_email = '${patEmail}' AND template_key IN ('identity_change_approved', 'identity_change_rejected');`,
    );
    expect(notifCount).toBe('2');

    const auditCount = runSql(
      `SELECT count(*) FROM public.audit_logs WHERE patient_id = (SELECT id FROM public.patients WHERE patient_code = '${patientCode}') AND action IN ('patient.identity_change_approved', 'patient.identity_change_rejected');`,
    );
    expect(auditCount).toBe('2');
  });
});
