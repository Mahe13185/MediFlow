// MediFlow Phase 11 — Short-Lived Audited Signed Download URL Edge Function
// Gateway JWT verification stays ENABLED (verify_jwt = true).
// Security notes:
//   - Issues a 60-second signed URL strictly AFTER authorize_document_download() succeeds
//     and records an immutable audit event (actor ID, patient ID, document ID, action, timestamp).
//   - Signed URLs are bearer credentials usable until expiry — keep TTL minimal (60s) and
//     NEVER write signed URLs to logs or audit tables.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { buildCorsHeaders } from '../_shared/cors.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNED_URL_TTL_SECONDS = 60;

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);
  const jsonResponse = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Document download service is misconfigured.' }, 503);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Missing authorization token.' }, 401);
  }
  const token = authHeader.slice('Bearer '.length).trim();

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return jsonResponse({ error: 'Invalid or expired session.' }, 401);
  }

  const { data: profile, error: profErr } = await supabaseAdmin
    .from('profiles')
    .select('id, role, is_active')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profErr || !profile || !profile.is_active) {
    return jsonResponse({ error: 'Account is inactive or unauthorized.' }, 403);
  }

  let documentId = '';
  let mode: 'download' | 'preview' = 'download';
  try {
    const body = (await req.json()) as { document_id?: unknown; mode?: unknown };
    documentId = typeof body.document_id === 'string' ? body.document_id.trim() : '';
    if (body.mode === 'preview') mode = 'preview';
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  if (!UUID_REGEX.test(documentId)) {
    return jsonResponse({ error: 'Valid document_id UUID is required.' }, 400);
  }

  // Authoritative RBAC + post-consult window + audit log check inside PostgreSQL
  const { data: authData, error: authErr } = await supabaseAdmin.rpc(
    'authorize_document_download',
    {
      p_document_id: documentId,
      p_actor_id: profile.id,
      p_actor_role: profile.role,
      p_mode: mode,
    },
  );

  if (authErr) {
    const msg = authErr.message.toLowerCase();
    const status = msg.includes('forbidden') ? 403 : msg.includes('not_found') ? 404 : 400;
    return jsonResponse({ error: authErr.message }, status);
  }

  const authorized = authData as {
    storage_bucket: string;
    storage_path: string;
    original_filename: string;
    mime_type: string;
  };

  const { data: signed, error: signErr } = await supabaseAdmin.storage
    .from(authorized.storage_bucket)
    .createSignedUrl(authorized.storage_path, SIGNED_URL_TTL_SECONDS, {
      download: mode === 'download' ? authorized.original_filename : undefined,
    });

  if (signErr || !signed?.signedUrl) {
    return jsonResponse({ error: 'Could not generate document access link.' }, 500);
  }

  // In local Docker `supabase functions serve`, SUPABASE_URL uses the internal hostname `http://kong:8000`.
  // Rewrite strictly internal kong origins to PUBLIC_SUPABASE_URL / local loopback so browsers can fetch the signed URL.
  let signedUrl = signed.signedUrl;
  const publicSupabaseUrl = Deno.env.get('PUBLIC_SUPABASE_URL') ?? 'http://127.0.0.1:54321';
  if (signedUrl.startsWith('http://kong:8000')) {
    signedUrl = signedUrl.replace('http://kong:8000', publicSupabaseUrl.replace(/\/$/, ''));
  }

  // Never log signedUrl! Return strictly to authorized caller.
  return jsonResponse(
    {
      signed_url: signedUrl,
      expires_in_seconds: SIGNED_URL_TTL_SECONDS,
      filename: authorized.original_filename,
      mime_type: authorized.mime_type,
    },
    200,
  );
});
