// MediFlow Phase 8 — Branded, HTML-escaped transactional email templates.
// Privacy rules:
//   - English only for MVP (Decision 17).
//   - Zero diagnoses, prescriptions, medical reports, document contents, or reason_for_visit.
//   - Minimize patient information in subject lines (no patient full names or internal patient IDs).
//   - Never embed auth tokens or sensitive secrets in ordinary portal links.

export interface EmailRenderResult {
  subject: string;
  html: string;
  text: string;
}

const BRAND = {
  deepTeal: '#005450',
  turquoise: '#07C4A9',
  softMint: '#E7F5F1',
  background: '#F5F7F6',
  primaryText: '#263C38',
  mutedText: '#4F6561',
  border: '#D5E4DF',
  white: '#FFFFFF',
};

export function escapeHtml(value: unknown): string {
  const str = String(value ?? '');
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function sanitizeSiteUrl(rawSiteUrl: string | undefined): string {
  const fallback = 'http://localhost:5173';
  if (!rawSiteUrl) return fallback;
  try {
    const parsed = new URL(rawSiteUrl);
    if (
      parsed.protocol === 'https:' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1'
    ) {
      return parsed.origin;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
}

function formatDateTime(iso: unknown, timezone = 'Asia/Kolkata'): string {
  if (typeof iso !== 'string' || !iso.trim()) return 'Scheduled time (see portal)';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Scheduled time (see portal)';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone,
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZoneName: 'short',
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

function renderLayout(opts: {
  preheader: string;
  heading: string;
  intro: string;
  details?: Array<{ label: string; value: string }>;
  note?: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): { html: string; text: string } {
  const detailRowsHtml = (opts.details ?? [])
    .map(
      (d) =>
        `<tr>
          <td style="padding:8px 12px;color:${BRAND.mutedText};font-size:13px;font-weight:600;border-bottom:1px solid ${BRAND.border};width:38%;">${escapeHtml(d.label)}</td>
          <td style="padding:8px 12px;color:${BRAND.primaryText};font-size:14px;border-bottom:1px solid ${BRAND.border};">${escapeHtml(d.value)}</td>
        </tr>`,
    )
    .join('');

  const detailsBlockHtml =
    detailRowsHtml.length > 0
      ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:20px 0;background:${BRAND.softMint};border:1px solid ${BRAND.border};border-radius:8px;border-collapse:separate;overflow:hidden;">${detailRowsHtml}</table>`
      : '';

  const noteBlockHtml = opts.note
    ? `<p style="margin:16px 0 0;font-size:13px;line-height:1.55;color:${BRAND.mutedText};">${escapeHtml(opts.note)}</p>`
    : '';

  const ctaBlockHtml =
    opts.ctaLabel && opts.ctaUrl
      ? `<div style="margin:24px 0 8px;">
          <a href="${escapeHtml(opts.ctaUrl)}" style="display:inline-block;background:${BRAND.deepTeal};color:${BRAND.white};text-decoration:none;font-size:14px;font-weight:600;padding:11px 22px;border-radius:8px;">${escapeHtml(opts.ctaLabel)}</a>
        </div>`
      : '';

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(opts.heading)}</title>
  </head>
  <body style="margin:0;padding:0;background:${BRAND.background};color:${BRAND.primaryText};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(opts.preheader)}</span>
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="padding:28px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:580px;background:${BRAND.white};border:1px solid ${BRAND.border};border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background:${BRAND.deepTeal};padding:20px 28px;border-bottom:4px solid ${BRAND.turquoise};">
                <div style="font-size:20px;font-weight:700;letter-spacing:-0.01em;color:${BRAND.white};">MediFlow</div>
                <div style="font-size:12px;color:${BRAND.softMint};margin-top:2px;">Healthcare, connected.</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:${BRAND.deepTeal};">${escapeHtml(opts.heading)}</h1>
                <p style="margin:0;font-size:15px;line-height:1.6;color:${BRAND.primaryText};">${escapeHtml(opts.intro)}</p>
                ${detailsBlockHtml}
                ${ctaBlockHtml}
                ${noteBlockHtml}
              </td>
            </tr>
            <tr>
              <td style="background:${BRAND.background};padding:16px 28px;border-top:1px solid ${BRAND.border};font-size:12px;line-height:1.5;color:${BRAND.mutedText};">
                This is an automated service message from MediFlow Hospital Management. For your privacy, medical details and documents are never included in emails — please sign in to your portal to view full records.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const textLines: string[] = [
    'MediFlow — Healthcare, connected.',
    '',
    opts.heading,
    '',
    opts.intro,
  ];
  if (opts.details && opts.details.length > 0) {
    textLines.push('');
    for (const d of opts.details) {
      textLines.push(`${d.label}: ${d.value}`);
    }
  }
  if (opts.ctaLabel && opts.ctaUrl) {
    textLines.push('', `${opts.ctaLabel}: ${opts.ctaUrl}`);
  }
  if (opts.note) {
    textLines.push('', opts.note);
  }
  textLines.push(
    '',
    'For your privacy, medical details and documents are never included in emails.',
  );

  return { html, text: textLines.join('\n') };
}

export function renderEmailTemplate(
  templateKey: string,
  payload: Record<string, unknown>,
  rawSiteUrl?: string,
): EmailRenderResult {
  const siteUrl = sanitizeSiteUrl(rawSiteUrl);
  const timezone = asString(payload.timezone, 'Asia/Kolkata');
  const apptCode = asString(payload.appointment_code, 'Scheduled appointment');
  const doctorName = asString(payload.doctor_name);
  const departmentName = asString(payload.department_name);
  const duration =
    typeof payload.duration_minutes === 'number' && payload.duration_minutes > 0
      ? `${payload.duration_minutes} minutes`
      : '';
  const recipientRole = asString(payload.recipient_role, 'patient');

  const commonApptDetails = (slotIso: unknown): Array<{ label: string; value: string }> => {
    const rows: Array<{ label: string; value: string }> = [
      { label: 'Reference', value: apptCode },
      { label: 'Date & Time', value: formatDateTime(slotIso, timezone) },
    ];
    if (doctorName) rows.push({ label: 'Doctor', value: doctorName });
    if (departmentName) rows.push({ label: 'Department', value: departmentName });
    if (duration) rows.push({ label: 'Duration', value: duration });
    return rows;
  };

  switch (templateKey) {
    case 'appointment_confirmed': {
      const { html, text } = renderLayout({
        preheader: 'Your hospital appointment is confirmed.',
        heading: 'Appointment Confirmed',
        intro: 'Your appointment has been scheduled and confirmed.',
        details: commonApptDetails(payload.slot_start),
        note: 'You may cancel or reschedule online up to 6 hours before your scheduled time. Within 6 hours, please contact the hospital Help Desk.',
        ctaLabel: 'View Appointments',
        ctaUrl: `${siteUrl}/patient/appointments`,
      });
      return { subject: 'MediFlow: Appointment Confirmed', html, text };
    }

    case 'doctor_appointment_booked': {
      const { html, text } = renderLayout({
        preheader: 'A new appointment has been booked on your schedule.',
        heading: 'New Appointment Scheduled',
        intro: 'A new consultation has been booked and confirmed on your schedule.',
        details: commonApptDetails(payload.slot_start),
        note: 'Sign in to the Doctor Portal to review appointment details.',
        ctaLabel: 'Open Doctor Schedule',
        ctaUrl: `${siteUrl}/doctor/appointments`,
      });
      return { subject: 'MediFlow: New Appointment Scheduled', html, text };
    }

    case 'appointment_reminder_24h': {
      const { html, text } = renderLayout({
        preheader: 'Reminder for your upcoming appointment tomorrow.',
        heading: '24-Hour Appointment Reminder',
        intro: 'This is a friendly reminder about your upcoming confirmed appointment.',
        details: commonApptDetails(payload.slot_start),
        note: 'Please arrive 10–15 minutes early for check-in at the Help Desk. If you need to make changes, please contact the Help Desk or visit the portal.',
        ctaLabel: 'Manage Appointment',
        ctaUrl: `${siteUrl}/patient/appointments`,
      });
      return { subject: 'MediFlow: Appointment Reminder', html, text };
    }

    case 'appointment_cancelled': {
      const isDoctor = recipientRole === 'doctor';
      const { html, text } = renderLayout({
        preheader: 'An appointment has been cancelled.',
        heading: 'Appointment Cancelled',
        intro: isDoctor
          ? 'An appointment on your schedule has been cancelled.'
          : 'Your appointment has been cancelled. Any pending reminders for this appointment have been stopped.',
        details: commonApptDetails(payload.slot_start),
        note: isDoctor
          ? 'This slot is now available on your schedule.'
          : 'If you wish to book a new time, please sign in to the Patient Portal or contact the Help Desk.',
        ctaLabel: isDoctor ? 'View Consultations' : 'Book Another Appointment',
        ctaUrl: isDoctor ? `${siteUrl}/doctor/appointments` : `${siteUrl}/patient/appointments`,
      });
      return { subject: 'MediFlow: Appointment Cancelled', html, text };
    }

    case 'appointment_rescheduled': {
      const isPrevDoctor = recipientRole === 'previous_doctor';
      const isDoctor = recipientRole === 'doctor' || isPrevDoctor;
      const details: Array<{ label: string; value: string }> = [
        { label: 'Reference', value: apptCode },
      ];
      if (payload.old_slot_start) {
        details.push({
          label: 'Previous Time',
          value: formatDateTime(payload.old_slot_start, timezone),
        });
      }
      if (!isPrevDoctor && payload.new_slot_start) {
        details.push({
          label: 'New Time',
          value: formatDateTime(payload.new_slot_start, timezone),
        });
      }
      if (doctorName && !isPrevDoctor) details.push({ label: 'Doctor', value: doctorName });
      if (departmentName && !isPrevDoctor) {
        details.push({ label: 'Department', value: departmentName });
      }

      const intro = isPrevDoctor
        ? 'An appointment previously on your schedule has been reassigned to another doctor.'
        : isDoctor
          ? 'An appointment on your schedule has been rescheduled.'
          : 'Your appointment has been rescheduled. Please review the updated time below.';

      const { html, text } = renderLayout({
        preheader: isPrevDoctor
          ? 'An appointment was reassigned from your schedule.'
          : 'Your appointment time has been updated.',
        heading: isPrevDoctor ? 'Appointment Reassigned' : 'Appointment Rescheduled',
        intro,
        details,
        note: isDoctor
          ? 'Sign in to the Doctor Portal to view your latest schedule.'
          : 'Any reminder scheduled for your previous time has been cancelled.',
        ctaLabel: isDoctor ? 'Open Doctor Schedule' : 'View Updated Appointment',
        ctaUrl: isDoctor ? `${siteUrl}/doctor/appointments` : `${siteUrl}/patient/appointments`,
      });
      return {
        subject: isPrevDoctor
          ? 'MediFlow: Appointment Reassigned'
          : 'MediFlow: Appointment Rescheduled',
        html,
        text,
      };
    }

    case 'doctor_leave_patient_notice': {
      const triggerType = asString(payload.trigger_type, 'doctor_leave');
      const heading =
        triggerType === 'hospital_holiday'
          ? 'Hospital Holiday — Appointment Update'
          : 'Doctor Unavailability — Appointment Update';
      const { html, text } = renderLayout({
        preheader: 'Action needed for your scheduled appointment.',
        heading,
        intro: asString(
          payload.message,
          'Your doctor is unavailable at your scheduled appointment time. Your appointment has been preserved and hospital staff will assist you with alternatives or cancellation.',
        ),
        details: commonApptDetails(payload.slot_start),
        note: 'No appointment is automatically cancelled or moved without your confirmation.',
        ctaLabel: 'Check Appointment Status',
        ctaUrl: `${siteUrl}/patient/appointments`,
      });
      return { subject: 'MediFlow: Important Appointment Update', html, text };
    }

    case 'replacement_proposal_patient': {
      const proposedDuration =
        typeof payload.proposed_duration_minutes === 'number'
          ? `${payload.proposed_duration_minutes} minutes`
          : duration;
      const details: Array<{ label: string; value: string }> = [
        { label: 'Original Reference', value: apptCode },
        {
          label: 'Proposed Time',
          value: formatDateTime(payload.proposed_slot_start, timezone),
        },
      ];
      if (proposedDuration) details.push({ label: 'Duration', value: proposedDuration });

      const { html, text } = renderLayout({
        preheader: 'An alternative appointment is ready for your review.',
        heading: 'Alternative Appointment Proposed',
        intro: asString(
          payload.message,
          'An alternative appointment has been proposed for your review. Please sign in to accept or decline.',
        ),
        details,
        note: 'Your original appointment stays preserved until you explicitly accept this alternative.',
        ctaLabel: 'Review Proposal',
        ctaUrl: `${siteUrl}/patient/appointments`,
      });
      return { subject: 'MediFlow: Alternative Appointment Proposed', html, text };
    }

    case 'admin_leave_resolution_task': {
      const triggerLabel =
        asString(payload.trigger_type) === 'hospital_holiday' ? 'Hospital Holiday' : 'Doctor Leave';
      const impacted =
        typeof payload.impacted_count === 'number' ? String(payload.impacted_count) : '1+';
      const { html, text } = renderLayout({
        preheader: 'Appointments require reassignment review.',
        heading: 'Resolution Tasks Created',
        intro: `${triggerLabel} was recorded and requires staff review for affected confirmed appointment(s).`,
        details: [
          { label: 'Trigger', value: triggerLabel },
          { label: 'Affected Appointments', value: impacted },
          { label: 'Starts', value: formatDateTime(payload.starts_at, timezone) },
          { label: 'Ends', value: formatDateTime(payload.ends_at, timezone) },
        ],
        note: 'Sign in to the Admin Portal to propose alternatives or coordinate with affected patients.',
        ctaLabel: 'Open Resolution Queue',
        ctaUrl: `${siteUrl}/admin/doctor-operations`,
      });
      return { subject: 'MediFlow Admin: Appointment Resolution Required', html, text };
    }

    case 'identity_change_approved':
    case 'identity_change_rejected': {
      const approved = templateKey === 'identity_change_approved';
      const details: Array<{ label: string; value: string }> = [
        {
          label: 'Field',
          value: asString(payload.field_name, 'Profile identity').replaceAll('_', ' '),
        },
        { label: 'Decision', value: approved ? 'Approved' : 'Rejected' },
      ];
      if (!approved && asString(payload.review_notes)) {
        details.push({ label: 'Reason', value: asString(payload.review_notes) });
      }
      const { html, text } = renderLayout({
        preheader: 'Your profile identity change request has been reviewed.',
        heading: approved ? 'Identity Change Approved' : 'Identity Change Not Approved',
        intro: asString(
          payload.explanation,
          approved
            ? 'Your requested profile identity change has been approved.'
            : 'Your requested profile identity change could not be approved at this time.',
        ),
        details,
        note: asString(
          payload.contact_instructions,
          'If you have questions or did not submit this request, please contact the hospital Help Desk.',
        ),
        ctaLabel: 'Open Patient Profile',
        ctaUrl: `${siteUrl}/patient/profile`,
      });
      return {
        subject: approved
          ? 'MediFlow: Identity Change Request Approved'
          : 'MediFlow: Identity Change Request Update',
        html,
        text,
      };
    }

    case 'doctor_application_approved':
    case 'doctor_application_rejected': {
      const approved = templateKey === 'doctor_application_approved';
      const details: Array<{ label: string; value: string }> = [
        { label: 'Decision', value: approved ? 'Approved' : 'Rejected' },
      ];
      if (!approved && asString(payload.review_reason)) {
        details.push({ label: 'Review Notes', value: asString(payload.review_reason) });
      }
      const { html, text } = renderLayout({
        preheader: 'Update on your MediFlow doctor onboarding application.',
        heading: approved ? 'Doctor Application Approved' : 'Doctor Application Update',
        intro: asString(
          payload.message,
          approved
            ? 'Your doctor onboarding application has been approved. Our team will finalize your account setup shortly.'
            : 'Your doctor onboarding application was not approved at this time.',
        ),
        details,
        note: asString(
          payload.contact_instructions,
          'If you have questions, please contact MediFlow hospital administration.',
        ),
      });
      return {
        subject: approved
          ? 'MediFlow: Doctor Application Approved'
          : 'MediFlow: Doctor Application Update',
        html,
        text,
      };
    }

    case 'doctor_account_provisioned': {
      const { html, text } = renderLayout({
        preheader: 'Your MediFlow Doctor Portal account is ready.',
        heading: 'Doctor Portal Account Ready',
        intro: asString(
          payload.message,
          'Your MediFlow Doctor Portal account is ready. Use your invitation email link to set your password and sign in.',
        ),
        details: asString(payload.doctor_code)
          ? [{ label: 'Doctor Code', value: asString(payload.doctor_code) }]
          : undefined,
        ctaLabel: 'Sign In to MediFlow',
        ctaUrl: `${siteUrl}/auth/login`,
      });
      return { subject: 'MediFlow: Your Doctor Portal Account Is Ready', html, text };
    }

    case 'doctor_profile_change_approved':
    case 'doctor_profile_change_rejected': {
      const approved = templateKey === 'doctor_profile_change_approved';
      const details: Array<{ label: string; value: string }> = [
        { label: 'Decision', value: approved ? 'Approved' : 'Rejected' },
      ];
      if (!approved && asString(payload.review_notes)) {
        details.push({ label: 'Review Notes', value: asString(payload.review_notes) });
      }
      const { html, text } = renderLayout({
        preheader: 'Update on your credential change request.',
        heading: approved ? 'Credential Update Approved' : 'Credential Update Not Approved',
        intro: approved
          ? 'Your submitted professional credential update has been approved and applied to your profile.'
          : 'Your submitted professional credential update could not be approved at this time.',
        details,
        ctaLabel: 'View Doctor Profile',
        ctaUrl: `${siteUrl}/doctor/profile`,
      });
      return {
        subject: approved
          ? 'MediFlow: Credential Update Approved'
          : 'MediFlow: Credential Update Review',
        html,
        text,
      };
    }

    default: {
      const { html, text } = renderLayout({
        preheader: 'You have an update from MediFlow.',
        heading: 'MediFlow Notification',
        intro: asString(
          payload.message,
          'Please sign in to your MediFlow portal to view your latest update.',
        ),
        ctaLabel: 'Open MediFlow',
        ctaUrl: siteUrl,
      });
      return { subject: 'MediFlow: Account Notification', html, text };
    }
  }
}
