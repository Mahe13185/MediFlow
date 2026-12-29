// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  renderEmailTemplate,
  sanitizeSiteUrl,
} from '../../../supabase/functions/_shared/email-templates';
import {
  bytesToBase64,
  computeSvixSignature,
  verifySvixWebhook,
} from '../../../supabase/functions/_shared/svix';

describe('Phase 8 email templates', () => {
  it('escapes HTML injection payloads in rendered emails', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );

    const rendered = renderEmailTemplate(
      'appointment_confirmed',
      {
        appointment_code: 'AP-<img src=x onerror=alert(1)>',
        doctor_name: 'Dr. <b>Test</b>',
        department_name: 'Cardiology & Care',
        slot_start: '2027-01-10T05:00:00Z',
        duration_minutes: 30,
      },
      'https://app.mediflow.example',
    );

    expect(rendered.html).not.toContain('<img src=x');
    expect(rendered.html).not.toContain('<b>Test</b>');
    expect(rendered.html).toContain('&lt;b&gt;Test&lt;/b&gt;');
    expect(rendered.subject).not.toContain('<img');
  });

  it('keeps subject lines free of patient identifiers and renders all core templates', () => {
    const keys = [
      'appointment_confirmed',
      'doctor_appointment_booked',
      'appointment_reminder_24h',
      'appointment_cancelled',
      'appointment_rescheduled',
      'doctor_leave_patient_notice',
      'replacement_proposal_patient',
      'admin_leave_resolution_task',
      'identity_change_approved',
      'identity_change_rejected',
      'doctor_application_approved',
      'doctor_application_rejected',
      'doctor_account_provisioned',
      'doctor_profile_change_approved',
      'doctor_profile_change_rejected',
    ];

    for (const key of keys) {
      const result = renderEmailTemplate(
        key,
        {
          appointment_code: 'AP-2027-000123',
          patient_code: 'MF-2027-999999',
          full_name: 'Confidential Patient Name',
          slot_start: '2027-01-10T05:00:00Z',
          old_slot_start: '2027-01-09T05:00:00Z',
          new_slot_start: '2027-01-10T05:00:00Z',
          proposed_slot_start: '2027-01-11T05:00:00Z',
          duration_minutes: 30,
        },
        'https://app.mediflow.example',
      );
      expect(result.subject).not.toContain('MF-2027-999999');
      expect(result.subject).not.toContain('Confidential Patient Name');
      expect(result.html).toContain('#005450');
      expect(result.text.length).toBeGreaterThan(20);
    }
  });

  it('sanitizes untrusted site URLs to safe defaults', () => {
    expect(sanitizeSiteUrl('javascript:alert(1)')).toBe('http://localhost:5173');
    expect(sanitizeSiteUrl('http://evil.example')).toBe('http://localhost:5173');
    expect(sanitizeSiteUrl('https://mediflow.hospital.in/path')).toBe(
      'https://mediflow.hospital.in',
    );
    expect(sanitizeSiteUrl('http://localhost:5173/extra')).toBe('http://localhost:5173');
  });
});

describe('Phase 8 Svix webhook verification', () => {
  const secret = `whsec_${bytesToBase64(new TextEncoder().encode('mediflow-unit-test-secret-bytes-123'))}`;
  const rawBody = JSON.stringify({
    type: 'email.delivered',
    created_at: '2027-01-01T10:00:00Z',
    data: { email_id: 're_test_123' },
  });

  it('accepts valid signatures and multiple v1 candidate headers', async () => {
    const nowSec = 1_800_000_000;
    const svixId = 'msg_unit_001';
    const svixTs = String(nowSec);
    const sig = await computeSvixSignature(secret, svixId, svixTs, rawBody);

    const ok = await verifySvixWebhook({
      secret,
      rawBody,
      svixId,
      svixTimestamp: svixTs,
      svixSignature: `v1,staleSignature== v1,${sig}`,
      nowSeconds: nowSec + 10,
    });
    expect(ok.valid).toBe(true);
  });

  it('rejects tampered payloads, wrong signatures, and timestamps outside replay window', async () => {
    const nowSec = 1_800_000_000;
    const svixId = 'msg_unit_002';
    const svixTs = String(nowSec);
    const sig = await computeSvixSignature(secret, svixId, svixTs, rawBody);

    const tampered = await verifySvixWebhook({
      secret,
      rawBody: rawBody.replace('email.delivered', 'email.bounced'),
      svixId,
      svixTimestamp: svixTs,
      svixSignature: `v1,${sig}`,
      nowSeconds: nowSec,
    });
    expect(tampered.valid).toBe(false);
    expect(tampered.reason).toBe('signature_mismatch');

    const expired = await verifySvixWebhook({
      secret,
      rawBody,
      svixId,
      svixTimestamp: String(nowSec - 301),
      svixSignature: `v1,${sig}`,
      nowSeconds: nowSec,
    });
    expect(expired.valid).toBe(false);
    expect(expired.reason).toBe('timestamp_out_of_tolerance');
  });
});
