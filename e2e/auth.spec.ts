import { expect, test } from '@playwright/test';
import {
  clearMailpit,
  createLocalUser,
  LOCAL_ANON_KEY,
  LOCAL_API_URL,
  runSql,
  waitForEmailLink,
} from './helpers';

const PW = 'MediFlowPass123';
const NEW_PW = 'MediFlowReset456';

test.describe.serial('MediFlow Phase 4 E2E Authentication & Security', () => {
  test.beforeAll(async () => {
    await clearMailpit();
  });

  test('1. Patient registration validation, Mailpit email verification, portal entry, and DB record', async ({
    page,
  }) => {
    const email = `e2e.pat.${Date.now()}@mediflow.invalid`;

    await page.goto('/auth/register');

    // Submit invalid data first and verify accessible field validation
    await page.getByLabel('Full legal name').fill('A');
    await page.getByLabel('Date of birth').fill('2999-01-01');
    await page.getByLabel('Mobile number').fill('12');
    await page.getByLabel('Email address').fill('not-an-email');
    await page.getByLabel('Password', { exact: true }).fill('short');
    await page.getByLabel('Confirm password').fill('mismatch');
    await page.getByRole('button', { name: 'Create patient account' }).click();

    await expect(page.getByText('Full legal name is required.')).toBeVisible();
    await expect(page.getByText('Date of birth cannot be in the future.')).toBeVisible();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();
    await expect(page.getByText('Password must be at least 10 characters.')).toBeVisible();
    await expect(page.getByText('Passwords do not match.')).toBeVisible();

    // Register valid synthetic patient
    await page.getByLabel('Full legal name').fill('E2E Synthetic Patient');
    await page.getByLabel('Date of birth').fill('1994-06-15');
    await page.getByLabel('Mobile number').fill('+91 98765 43210');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PW);
    await page.getByLabel('Confirm password').fill(PW);
    await page.getByLabel('Blood group').fill('B+');
    await page.getByRole('button', { name: 'Create patient account' }).click();

    await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();

    // Retrieve real verification link from Mailpit and open it
    const verifyLink = await waitForEmailLink(email, 'Confirm');
    await page.goto(verifyLink);
    await expect(page).toHaveURL(/\/patient$/);
    await expect(
      page.getByRole('heading', { name: 'Welcome, E2E Synthetic Patient' }),
    ).toBeVisible();

    // Verify DB patient record, generated MF-YYYY-XXXXXX ID, and ZERO duplicates
    const count = runSql(`SELECT count(*) FROM public.patients WHERE lower(email) = '${email}';`);
    expect(count).toBe('1');
    const code = runSql(
      `SELECT patient_code FROM public.patients WHERE lower(email) = '${email}';`,
    );
    expect(code).toMatch(/^MF-\d{4}-\d{6}$/);
    const role = runSql(`SELECT role FROM public.profiles WHERE lower(email) = '${email}';`);
    expect(role).toBe('patient');
  });

  test('2. Login, invalid credentials, refresh restore, expired session, multi-tab sync & logout', async ({
    browser,
  }) => {
    const email = `e2e.sess.${Date.now()}@mediflow.invalid`;
    await createLocalUser({ email, password: PW, fullName: 'Session Patient' });

    const context = await browser.newContext();
    const page = await context.newPage();

    // Unauthenticated direct URL access redirects cleanly to /auth/login
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/auth\/login$/);
    await page.goto('/doctor');
    await expect(page).toHaveURL(/\/auth\/login$/);
    await page.goto('/helpdesk');
    await expect(page).toHaveURL(/\/auth\/login$/);
    await page.goto('/patient');
    await expect(page).toHaveURL(/\/auth\/login$/);

    // Invalid credentials show safe generic error
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill('WrongPassword99');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Incorrect email or password.')).toBeVisible();

    // Valid login redirects to /patient
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/patient$/);

    // Browser refresh restores session cleanly (no redirect loop)
    await page.reload();
    await expect(page).toHaveURL(/\/patient$/);
    await expect(page.getByText('Session Patient')).toBeVisible();

    // Open second tab in same context — shares session
    const page2 = await context.newPage();
    await page2.goto('/patient');
    await expect(page2).toHaveURL(/\/patient$/);
    await expect(page2.getByText('Session Patient')).toBeVisible();

    // Sign out from Tab 1 -> Tab 2 updates/redirects when reloaded or synced
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/auth\/login$/);
    await expect(page2).toHaveURL(/\/auth\/login$/);

    // Corrupt/expired stored token handled gracefully -> redirects to /auth/login (no loop)
    await page.evaluate(() => {
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.includes('auth-token')) {
          window.localStorage.setItem(
            key,
            JSON.stringify({
              access_token: 'invalid.expired.token',
              refresh_token: 'invalid-refresh',
              expires_at: 1,
              token_type: 'bearer',
            }),
          );
        }
      }
    });
    await page.goto('/patient');
    await expect(page).toHaveURL(/\/auth\/login$/);

    await context.close();
  });

  test('3. Password recovery E2E via Mailpit (old password fails, new password succeeds)', async ({
    page,
  }) => {
    const email = `e2e.rec.${Date.now()}@mediflow.invalid`;
    await createLocalUser({ email, password: PW, fullName: 'Recovery Patient' });

    await page.goto('/auth/forgot-password');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Send recovery link' }).click();
    await expect(page.getByText(/If an account exists for/i)).toBeVisible();

    const recoveryLink = await waitForEmailLink(email, 'Reset');
    await page.goto(recoveryLink);
    await expect(page).toHaveURL(/\/auth\/reset-password/);
    await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();

    await page.getByLabel('New password', { exact: true }).fill(NEW_PW);
    await page.getByLabel('Confirm new password').fill(NEW_PW);
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByText('Your password has been updated successfully.')).toBeVisible();

    // Sign out first (recovery link creates a session) so we can verify old vs new password login
    await page.evaluate(() => window.localStorage.clear());

    // Old password rejected via API
    const oldRes = await fetch(`${LOCAL_API_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: LOCAL_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PW }),
    });
    expect(oldRes.status).toBe(400);

    // New password logs in via UI
    await page.goto('/auth/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill(NEW_PW);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/patient$/);
  });

  test('4. Database-backed roles & account status restrictions', async ({ browser }) => {
    const ts = Date.now();
    const deptId = runSql(
      `SELECT id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;`,
    );

    const patEmail = `e2e.role.pat.${ts}@mediflow.invalid`;
    const patDeactEmail = `e2e.role.pdea.${ts}@mediflow.invalid`;
    const docPendEmail = `e2e.role.dpend.${ts}@mediflow.invalid`;
    const docRejEmail = `e2e.role.drej.${ts}@mediflow.invalid`;
    const docDeactEmail = `e2e.role.ddea.${ts}@mediflow.invalid`;
    const hdEmail = `e2e.role.hd.${ts}@mediflow.invalid`;
    const admEmail = `e2e.role.adm.${ts}@mediflow.invalid`;

    await createLocalUser({ email: patEmail, password: PW, fullName: 'Role Patient' });
    const patDeactUid = await createLocalUser({
      email: patDeactEmail,
      password: PW,
      fullName: 'Deact Patient',
    });
    runSql(`UPDATE public.profiles SET is_active = false WHERE id = '${patDeactUid}';`);

    await createLocalUser({ email: docPendEmail, password: PW, fullName: 'Pending Doc' });
    runSql(
      `INSERT INTO public.doctor_applications (applicant_email, full_name, phone, department_id, specialty, qualifications, license_number, status)
       VALUES ('${docPendEmail}', 'Pending Doc', '9000011111', '${deptId}', 'General Medicine', 'MBBS', 'PEND-${ts}', 'pending');`,
    );

    const admUid = await createLocalUser({ email: admEmail, password: PW, fullName: 'Admin User' });
    runSql(`UPDATE public.profiles SET role = 'admin' WHERE id = '${admUid}';`);

    await createLocalUser({ email: docRejEmail, password: PW, fullName: 'Rejected Doc' });
    runSql(
      `INSERT INTO public.doctor_applications (applicant_email, full_name, phone, department_id, specialty, qualifications, license_number, status, reviewed_by, reviewed_at, rejection_reason)
       VALUES ('${docRejEmail}', 'Rejected Doc', '9000011112', '${deptId}', 'General Medicine', 'MBBS', 'REJ-${ts}', 'rejected', '${admUid}', now(), 'Synthetic test rejection reason.');`,
    );

    const docDeactUid = await createLocalUser({
      email: docDeactEmail,
      password: PW,
      fullName: 'Deact Doc',
    });
    runSql(`UPDATE public.profiles SET role = 'doctor' WHERE id = '${docDeactUid}';`);
    runSql(
      `INSERT INTO public.doctors (profile_id, department_id, specialty, qualifications, license_number, status, accepts_bookings, deactivated_at)
       VALUES ('${docDeactUid}', '${deptId}', 'General Medicine', 'MBBS, MD', 'DEACT-${ts}', 'deactivated', false, now());`,
    );

    const hdUid = await createLocalUser({
      email: hdEmail,
      password: PW,
      fullName: 'Help Desk User',
    });
    runSql(`UPDATE public.profiles SET role = 'receptionist' WHERE id = '${hdUid}';`);

    const loginInFreshContext = async (email: string) => {
      const ctx = await browser.newContext();
      const p = await ctx.newPage();
      await p.goto('/auth/login');
      await p.getByLabel('Email address').fill(email);
      await p.getByLabel('Password').fill(PW);
      await p.getByRole('button', { name: 'Sign in' }).click();
      return { ctx, p };
    };

    // Patient blocked from Doctor, Admin, Help Desk (redirected back to /patient)
    {
      const { ctx, p } = await loginInFreshContext(patEmail);
      await expect(p).toHaveURL(/\/patient$/);
      for (const path of ['/doctor', '/admin', '/helpdesk']) {
        await p.goto(path);
        await expect(p).toHaveURL(/\/patient$/);
      }
      await ctx.close();
    }

    // Deactivated patient blocked
    {
      const { ctx, p } = await loginInFreshContext(patDeactEmail);
      await expect(p.getByText(/currently deactivated/i)).toBeVisible();
      await p.goto('/patient');
      await expect(p.getByRole('heading', { name: 'Access restricted' })).toBeVisible();
      await ctx.close();
    }

    // Pending doctor application cannot enter Doctor Portal (sees explicit restriction message)
    {
      const { ctx, p } = await loginInFreshContext(docPendEmail);
      await expect(p).toHaveURL(/\/patient$/);
      await p.goto('/doctor');
      await expect(p.getByRole('heading', { name: 'Access restricted' })).toBeVisible();
      await expect(
        p.getByText(/onboarding application is still under administrator review/i),
      ).toBeVisible();
      await ctx.close();
    }

    // Rejected doctor application cannot enter Doctor Portal (sees explicit restriction message)
    {
      const { ctx, p } = await loginInFreshContext(docRejEmail);
      await expect(p).toHaveURL(/\/patient$/);
      await p.goto('/doctor');
      await expect(p.getByRole('heading', { name: 'Access restricted' })).toBeVisible();
      await expect(p.getByText(/onboarding application was not approved/i)).toBeVisible();
      await ctx.close();
    }

    // Deactivated doctor blocked from /doctor
    {
      const { ctx, p } = await loginInFreshContext(docDeactEmail);
      await expect(p.getByText(/doctor account is currently deactivated/i)).toBeVisible();
      await p.goto('/doctor');
      await expect(p.getByRole('heading', { name: 'Access restricted' })).toBeVisible();
      await ctx.close();
    }

    // Authorized receptionist -> /helpdesk
    {
      const { ctx, p } = await loginInFreshContext(hdEmail);
      await expect(p).toHaveURL(/\/helpdesk$/);
      await expect(p.getByRole('heading', { name: 'Help Desk Operations' })).toBeVisible();
      await ctx.close();
    }

    // Authorized admin -> /admin
    {
      const { ctx, p } = await loginInFreshContext(admEmail);
      await expect(p).toHaveURL(/\/admin$/);
      await expect(p.getByRole('heading', { name: 'Hospital Administration' })).toBeVisible();
      await ctx.close();
    }
  });
});
