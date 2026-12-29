// MediFlow Phase 6 Milestone 1 — Trusted Server-Side Doctor Account Provisioning Edge Function
// JWT verification stays ENABLED (verify_jwt = true).
// Only an active Admin may invoke this endpoint.
// Service-role credentials live strictly inside the Edge Function runtime — NEVER in frontend code.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { buildCorsHeaders } from '../_shared/cors.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const siteUrl = Deno.env.get('SITE_URL') ?? 'http://localhost:5173';

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Provisioning service is misconfigured.' }, 500, corsHeaders);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Missing authorization token.' }, 401, corsHeaders);
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Authenticate caller JWT authoritatively
  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return jsonResponse({ error: 'Invalid or expired session.' }, 401, corsHeaders);
  }

  const callerId = userData.user.id;

  // 2. Verify active Admin role in public.profiles
  const { data: profile, error: profErr } = await supabaseAdmin
    .from('profiles')
    .select('role, is_active')
    .eq('id', callerId)
    .maybeSingle();

  if (profErr || !profile || !profile.is_active || profile.role !== 'admin') {
    return jsonResponse(
      { error: 'Only active Admin staff may provision doctor accounts.' },
      403,
      corsHeaders,
    );
  }

  // 3. Parse and validate application ID
  let applicationId = '';
  try {
    const body = (await req.json()) as { application_id?: unknown };
    applicationId = typeof body.application_id === 'string' ? body.application_id.trim() : '';
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
  }

  if (!UUID_REGEX.test(applicationId)) {
    return jsonResponse({ error: 'Valid application_id UUID is required.' }, 400, corsHeaders);
  }

  // 4. Atomically claim application for provisioning (idempotent + concurrent guard)
  const { data: claim, error: claimErr } = await supabaseAdmin.rpc('begin_doctor_provisioning', {
    p_application_id: applicationId,
    p_admin_id: callerId,
  });

  if (claimErr) {
    const msg = claimErr.message.toLowerCase();
    const status = msg.includes('in_progress') ? 409 : msg.includes('not_found') ? 404 : 400;
    return jsonResponse({ error: claimErr.message }, status, corsHeaders);
  }

  const claimObj = claim as {
    state: string;
    doctor_id?: string;
    applicant_email: string;
    full_name: string;
    phone?: string;
  };

  if (claimObj.state === 'already_provisioned') {
    return jsonResponse(
      {
        provisioning_status: 'provisioned',
        doctor_id: claimObj.doctor_id,
        idempotent_replay: true,
      },
      200,
      corsHeaders,
    );
  }

  // 5. Locate existing auth user OR invite a new auth user (never hardcode passwords)
  try {
    const { data: existingUid, error: lookupErr } = await supabaseAdmin.rpc(
      'find_auth_user_id_by_email',
      { p_email: claimObj.applicant_email },
    );

    if (lookupErr) {
      throw new Error('Could not verify existing account state.');
    }

    let authUserId = typeof existingUid === 'string' ? existingUid : null;

    if (!authUserId) {
      const { data: invited, error: inviteErr } = await supabaseAdmin.auth.admin.inviteUserByEmail(
        claimObj.applicant_email,
        {
          redirectTo: `${siteUrl}/auth/reset-password`,
          data: {
            full_name: claimObj.full_name,
            phone: claimObj.phone ?? null,
          },
        },
      );

      if (inviteErr || !invited?.user?.id) {
        throw new Error(inviteErr?.message ?? 'Auth user invitation failed.');
      }

      authUserId = invited.user.id;
    }

    // 6. Atomically promote profile, create doctors row, audit, and queue notification
    const { data: completed, error: completeErr } = await supabaseAdmin.rpc(
      'complete_doctor_provisioning',
      {
        p_application_id: applicationId,
        p_auth_user_id: authUserId,
        p_admin_id: callerId,
      },
    );

    if (completeErr) {
      throw new Error(completeErr.message);
    }

    return jsonResponse(completed as Record<string, unknown>, 200, corsHeaders);
  } catch (err) {
    const summary = err instanceof Error ? err.message.slice(0, 280) : 'Provisioning failed.';
    await supabaseAdmin.rpc('fail_doctor_provisioning', {
      p_application_id: applicationId,
      p_admin_id: callerId,
      p_error_summary: summary,
    });

    return jsonResponse(
      {
        provisioning_status: 'failed',
        error:
          'Doctor account provisioning failed. The application remains approved and can be retried.',
      },
      500,
      corsHeaders,
    );
  }
});
