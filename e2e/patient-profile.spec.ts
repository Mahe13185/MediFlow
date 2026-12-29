import { expect, test } from '@playwright/test';
import { clearMailpit, createLocalUser, LOCAL_MAILPIT_URL, runSql } from './helpers';

const PW = 'MediFlowPass123';

interface MailpitListItem {
  ID: string;
  To: Array<{ Address: string }>;
  Subject: string;
}

async function waitForAllEmailChangeLinks(
  targetEmails: string[],
  timeoutMs = 15_000,
): Promise<string[]> {
  const deadline = Date.now() + timeoutMs;
  const targets = targetEmails.map((e) => e.toLowerCase());
  const collected = new Map<string, string>();

  while (Date.now() < deadline && collected.size < targets.length) {
    const res = await fetch(`${LOCAL_MAILPIT_URL}/api/v1/messages`);
    if (res.ok) {
      const data = (await res.json()) as { messages?: MailpitListItem[] };
      for (const msg of data.messages ?? []) {
        const matchedTo = msg.To.find((t) => targets.includes(t.Address.toLowerCase()));
        if (!matchedTo) continue;
        const key = matchedTo.Address.toLowerCase();
        if (collected.has(key)) continue;

        const detailRes = await fetch(`${LOCAL_MAILPIT_URL}/api/v1/message/${msg.ID}`);
        const detail = (await detailRes.json()) as { HTML?: string; Text?: string };
        const body = (detail.HTML ?? detail.Text ?? '').replaceAll('&amp;', '&');
        const linkMatch = body.match(/http:\/\/127\.0\.0\.1:54321\/auth\/v1\/verify[^\s"'<>]+/);
        if (linkMatch?.[0]) {
          collected.set(key, linkMatch[0]);
        }
      }
    }
    if (collected.size < targets.length) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  return targets.map((t) => collected.get(t)).filter((link): link is string => Boolean(link));
}

test.describe.serial('MediFlow Phase 5 Milestone 1 — Patient Profile Management E2E', () => {
  test.beforeAll(async () => {
    await clearMailpit();
  });

  test('1. Patient dashboard, editable contact details, legal identity request, email change & expired link', async ({
    page,
  }) => {
    const ts = Date.now();
    const email = `e2e.p5.${ts}@mediflow.invalid`;
    const newEmail = `e2e.p5.new.${ts}@mediflow.invalid`;
    await createLocalUser({
      email,
      password: PW,
      fullName: 'Priya Synthetic',
      dob: '1992-04-15',
      phone: '+91 98000 12345',
    });

    const originalCode = runSql(
      `SELECT patient_code FROM public.patients WHERE lower(email) = '${email}';`,
    );
    expect(originalCode).toMatch(/^MF-\d{4}-\d{6}$/);

    // Sign in and verify real Patient Dashboard (no fabricated stats)
    await page.goto('/auth/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/patient$/);
    await expect(page.getByRole('heading', { name: 'Welcome, Priya Synthetic' })).toBeVisible();
    await expect(page.getByTestId('patient-id-value')).toHaveText(originalCode);
    await expect(page.getByText('Active Account')).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    await expect(page.getByText(/Upcoming Appointments \(0\)/i)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Book an appointment' })).toBeVisible();

    // Navigate to Profile Management
    await page.getByRole('link', { name: 'Edit Profile' }).click();
    await expect(page).toHaveURL(/\/patient\/profile$/);

    // Update editable contact & address details
    await page.getByLabel('Mobile number *').fill('+91 98765 00001');
    await page.getByLabel('Blood group').selectOption('A+');
    await page.getByLabel('Address line 1').fill('15 Lavelle Road');
    await page.getByLabel('City').fill('Bengaluru');
    await page.getByLabel('State').fill('Karnataka');
    await page.getByLabel('Postal code').fill('560001');
    await page.getByLabel('Contact name').fill('Asha Synthetic');
    await page.getByLabel('Contact phone').fill('+91 98765 00002');
    await page.getByRole('button', { name: 'Save contact details' }).click();
    await expect(
      page.getByText('Your contact and profile details have been updated.'),
    ).toBeVisible();

    // Reload and verify persistence + unchanged Patient ID
    await page.reload();
    await expect(page.getByLabel('Mobile number *')).toHaveValue('+91 98765 00001');
    await expect(page.getByLabel('Address line 1')).toHaveValue('15 Lavelle Road');
    await expect(page.getByText(originalCode, { exact: true })).toBeVisible();

    // Submit legal identity change request with confirmation dialog
    await page.getByLabel('Requested full legal name').fill('Priya S. Synthetic');
    await page.getByLabel('Reason for change *').fill('Middle initial correction after review');
    await page.getByRole('button', { name: 'Submit change request' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm & submit' }).click();
    await expect(page.getByText(/marked Pending review/i)).toBeVisible();
    await expect(page.getByText('Pending review').first()).toBeVisible();
    await expect(page.getByText('Priya S. Synthetic')).toBeVisible();

    // Verify existing verified name in DB is UNCHANGED
    const dbName = runSql(
      `SELECT full_legal_name FROM public.patients WHERE lower(email) = '${email}';`,
    );
    expect(dbName).toBe('Priya Synthetic');

    // Duplicate pending request blocked by disabled form state
    await expect(page.getByRole('button', { name: 'Submit change request' })).toBeDisabled();

    // Expired email-change verification link shows clear safe error state
    await page.goto('/auth/callback?error=access_denied&error_code=otp_expired');
    await expect(page.getByRole('heading', { name: 'Verification link expired' })).toBeVisible();
    await expect(page.getByText(/expired or has already been used/i)).toBeVisible();
    await page.getByRole('link', { name: 'Return to profile settings' }).click();
    await expect(page).toHaveURL(/\/patient\/profile$/);

    // Email change flow via Supabase Auth + Mailpit (handles double_confirm_changes)
    await page.getByLabel('New email address').fill(newEmail);
    await page.getByRole('button', { name: 'Request email change' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Send verification link' }).click();
    await expect(page.getByText(/Verification link\(s\) sent/i)).toBeVisible();

    const links = await waitForAllEmailChangeLinks([email, newEmail]);
    expect(links.length).toBeGreaterThanOrEqual(1);
    for (const link of links) {
      await page.goto(link);
    }

    // Verify auth.users, profiles, and patients email all synchronized
    const dbProfileEmail = runSql(
      `SELECT email FROM public.profiles WHERE id = (SELECT id FROM auth.users WHERE lower(email) = '${newEmail}');`,
    );
    const dbPatientEmail = runSql(
      `SELECT email FROM public.patients WHERE patient_code = '${originalCode}';`,
    );
    expect(dbProfileEmail).toBe(newEmail);
    expect(dbPatientEmail).toBe(newEmail);
  });
});
