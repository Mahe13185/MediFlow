// MediFlow Phase 11 — Secure Document Upload Edge Function
// Gateway JWT verification stays ENABLED (verify_jwt = true).
// Validates caller identity, role, magic bytes, MIME type, size limit, and safe server path.
// Uploads exclusively through service_role to private 'patient-documents' bucket.
// Cleans up orphaned Storage objects if finalization fails. Never logs file bytes or signed URLs.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { buildCorsHeaders } from '../_shared/cors.ts';
import {
  sanitizeDocumentFilename,
  sha256HexBytes,
  validateDocumentBytes,
} from '../_shared/file-validation.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    return jsonResponse({ error: 'Document service is misconfigured.' }, 503);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Missing authorization token.' }, 401);
  }
  const token = authHeader.slice('Bearer '.length).trim();

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Authoritatively authenticate caller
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

  if (profile.role !== 'patient' && profile.role !== 'doctor') {
    return jsonResponse(
      { error: 'Only patients and authorized doctors may upload documents.' },
      403,
    );
  }

  // 2. Parse multipart form-data (never accept client storage_path!)
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonResponse({ error: 'Expected multipart/form-data upload payload.' }, 400);
  }

  const fileEntry = form.get('file');
  if (!(fileEntry instanceof File)) {
    return jsonResponse({ error: 'A document file is required.' }, 400);
  }

  const patientId = String(form.get('patient_id') ?? '').trim();
  const appointmentIdRaw = String(form.get('appointment_id') ?? '').trim();
  const category = String(form.get('category') ?? 'other')
    .trim()
    .toLowerCase();
  const title = String(form.get('title') ?? '').trim();
  const idempotencyKey = String(form.get('idempotency_key') ?? '').trim() || null;

  if (!UUID_REGEX.test(patientId)) {
    return jsonResponse({ error: 'Valid patient_id UUID is required.' }, 400);
  }
  if (appointmentIdRaw && !UUID_REGEX.test(appointmentIdRaw)) {
    return jsonResponse({ error: 'Invalid appointment_id UUID.' }, 400);
  }

  // 3. Read configured hospital max size & validate magic bytes BEFORE touching Storage
  const { data: settings } = await supabaseAdmin
    .from('hospital_settings')
    .select('max_document_size_bytes')
    .eq('id', 1)
    .maybeSingle();
  const maxBytes = settings?.max_document_size_bytes ?? 10 * 1024 * 1024;

  if (fileEntry.size <= 0 || fileEntry.size > maxBytes) {
    return jsonResponse(
      {
        error: `File exceeds the maximum allowed size (${Math.floor(maxBytes / (1024 * 1024))} MB).`,
      },
      400,
    );
  }

  const bytes = new Uint8Array(await fileEntry.arrayBuffer());
  const validation = validateDocumentBytes({
    bytes,
    declaredMime: fileEntry.type || '',
    maxBytes,
  });

  if (!validation.ok) {
    return jsonResponse({ error: validation.error }, 400);
  }

  const safeFilename = sanitizeDocumentFilename(fileEntry.name || 'document');
  const checksum = await sha256HexBytes(bytes);

  // 4. Authorize & reserve DB metadata row with server-generated opaque storage path
  const { data: authData, error: authErr } = await supabaseAdmin.rpc('authorize_document_upload', {
    p_actor_id: profile.id,
    p_actor_role: profile.role,
    p_patient_id: patientId,
    p_appointment_id: appointmentIdRaw || null,
    p_category: category,
    p_title: title,
    p_original_filename: safeFilename,
    p_mime_type: validation.detectedMime,
    p_file_size_bytes: bytes.byteLength,
    p_idempotency_key: idempotencyKey,
  });

  if (authErr) {
    const msg = authErr.message.toLowerCase();
    const status = msg.includes('forbidden') ? 403 : msg.includes('not_found') ? 404 : 400;
    return jsonResponse({ error: authErr.message }, status);
  }

  const authObj = authData as {
    idempotent_replay: boolean;
    document_id: string;
    storage_path: string;
    upload_status: string;
  };

  if (authObj.idempotent_replay) {
    return jsonResponse(
      {
        document_id: authObj.document_id,
        upload_status: authObj.upload_status,
        idempotent_replay: true,
      },
      200,
    );
  }

  // 5. Upload bytes privately to server-generated path (upsert: false prevents overwrite)
  const { error: uploadErr } = await supabaseAdmin.storage
    .from('patient-documents')
    .upload(authObj.storage_path, bytes, {
      contentType: validation.detectedMime,
      upsert: false,
    });

  if (uploadErr) {
    await supabaseAdmin.rpc('finalize_document_upload', {
      p_document_id: authObj.document_id,
      p_actor_id: profile.id,
      p_verified: false,
      p_actual_size_bytes: bytes.byteLength,
      p_sha256_checksum: null,
      p_rejection_reason: 'Private storage upload failed.',
    });
    return jsonResponse({ error: 'Could not store document securely. Please retry.' }, 500);
  }

  // 6. Finalize document row; on failure remove orphaned Storage blob immediately
  const { data: finalized, error: finalizeErr } = await supabaseAdmin.rpc(
    'finalize_document_upload',
    {
      p_document_id: authObj.document_id,
      p_actor_id: profile.id,
      p_verified: true,
      p_actual_size_bytes: bytes.byteLength,
      p_sha256_checksum: checksum,
      p_rejection_reason: null,
    },
  );

  if (finalizeErr) {
    // Cleanup orphan object so unindexed blobs never linger in Storage
    await supabaseAdmin.storage.from('patient-documents').remove([authObj.storage_path]);
    return jsonResponse({ error: 'Document finalization failed; upload rolled back.' }, 500);
  }

  return jsonResponse(
    {
      document_id: (finalized as { id: string }).id,
      upload_status: 'verified',
      mime_type: validation.detectedMime,
      file_size_bytes: bytes.byteLength,
      idempotent_replay: false,
    },
    201,
  );
});
