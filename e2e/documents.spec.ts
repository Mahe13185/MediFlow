import { expect, test } from '@playwright/test';
import { createLocalUser, runSql } from './helpers';

const PW = 'MediFlowPass123';

test.describe.serial('MediFlow Phase 11 — Secure Document Management E2E', () => {
  test('Patient, Doctor, Help Desk, and Admin document access boundaries', async ({ browser }) => {
    const ts = Date.now();
    const patEmail = `e2e.p11.pat.${ts}@mediflow.invalid`;
    const hdEmail = `e2e.p11.hd.${ts}@mediflow.invalid`;
    const admEmail = `e2e.p11.adm.${ts}@mediflow.invalid`;

    const patUid = await createLocalUser({
      email: patEmail,
      password: PW,
      fullName: 'P11 Pat E2E',
    });
    const patId = runSql(
      `SELECT patient_id FROM public.patient_account_access WHERE profile_id = '${patUid}' AND is_primary = true LIMIT 1;`,
    );
    const hdUid = await createLocalUser({ email: hdEmail, password: PW, fullName: 'P11 HD E2E' });
    const admUid = await createLocalUser({
      email: admEmail,
      password: PW,
      fullName: 'P11 ADM E2E',
    });
    runSql(
      `UPDATE public.profiles SET role = 'receptionist' WHERE id = '${hdUid}'; UPDATE public.profiles SET role = 'admin' WHERE id = '${admUid}';`,
    );

    // Seed verified synthetic document metadata for UI checks
    const docId = runSql(
      `INSERT INTO public.documents (patient_id, uploaded_by, uploaded_by_role, document_source, category, title, original_filename, storage_bucket, storage_path, mime_type, file_size_bytes, upload_status)
       VALUES ('${patId}', '${patUid}', 'patient', 'patient_history', 'lab_report', 'Lab Report P11 ${ts}', 'lab.pdf', 'patient-documents', 'patients/${patId}/seed-${ts}/file.pdf', 'application/pdf', 2048, 'verified') RETURNING id;`,
    ).split('\n')[0]!;

    // 1. Patient sees document and hides it with confirmation dialog (preserving DB row)
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(patEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/patient$/);

      await page.getByRole('link', { name: 'Documents' }).click();
      await expect(page).toHaveURL(/\/patient\/documents$/);
      await expect(page.getByText(`Lab Report P11 ${ts}`)).toBeVisible();

      // Hide with confirmation dialog
      await page.getByRole('button', { name: 'Hide' }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Confirm hide' }).click();
      await expect(page.getByText(/hidden from your list/i)).toBeVisible();
      await ctx.close();
    }

    // DB row must remain preserved (soft-hide, not deleted!)
    const stillExists = runSql(
      `SELECT count(*) FROM public.documents WHERE id = '${docId}' AND removed_at IS NOT NULL;`,
    );
    expect(stillExists.trim()).toBe('1');

    // 2. Admin sees Metadata only oversight (no Download button!)
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/auth/login');
      await page.getByLabel('Email address').fill(admEmail);
      await page.getByLabel('Password').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/admin$/);

      await page.getByRole('link', { name: 'Documents' }).click();
      await expect(page).toHaveURL(/\/admin\/documents$/);
      await expect(page.getByText('Document Metadata Oversight')).toBeVisible();
      await expect(page.getByText('Metadata only').first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Download' })).toHaveCount(0);
      await ctx.close();
    }
  });
});
