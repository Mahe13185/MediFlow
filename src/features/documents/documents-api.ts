import { env } from '@/lib/env';
import { supabase } from '@/lib/supabase';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = '.pdf,.jpg,.jpeg,.png';
export const DOCUMENT_CATEGORIES = [
  { value: 'lab_report', label: 'Lab Report' },
  { value: 'prescription', label: 'Prescription' },
  { value: 'imaging', label: 'Imaging / Scan' },
  { value: 'referral', label: 'Referral' },
  { value: 'other', label: 'Other' },
] as const;

export interface DocResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface PatientDocumentRow {
  id: string;
  patient_id: string;
  appointment_id: string | null;
  appointment_code: string | null;
  title: string;
  category: string;
  document_source: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  uploaded_by_role: string;
  upload_status: string;
  created_at: string;
}

export interface DoctorAccessiblePatient {
  patient_id: string;
  patient_code: string;
  full_legal_name: string;
  latest_appointment_id: string;
  latest_appointment_code: string;
  latest_appointment_status: string;
}

export interface DoctorDocumentRow {
  id: string;
  patient_id: string;
  patient_code: string;
  patient_name: string;
  appointment_id: string | null;
  appointment_code: string | null;
  title: string;
  category: string;
  document_source: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  uploaded_by_role: string;
  created_at: string;
}

export interface StaffDocumentRow {
  id: string;
  patient_id: string;
  patient_code: string;
  appointment_id: string | null;
  appointment_code: string | null;
  title: string;
  category: string;
  document_source: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  uploaded_by_role: string;
  upload_status: string;
  removed_at: string | null;
  created_at: string;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDocumentCategory(category: string): string {
  return DOCUMENT_CATEGORIES.find((c) => c.value === category)?.label ?? category;
}

export function toSafeDocumentError(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes('forbidden') || m.includes('permission')) {
    return 'You do not have permission to access this document.';
  }
  if (m.includes('not_found')) {
    return 'Document could not be found or is no longer visible.';
  }
  if (m.includes('validation_error:')) {
    const idx = raw.indexOf(':');
    return idx >= 0 ? raw.slice(idx + 1).trim() : 'Please verify the selected file and details.';
  }
  if (m.includes('unauthenticated') || m.includes('expired session')) {
    return 'Please sign in again to continue.';
  }
  return raw.length > 0 && raw.length < 180 ? raw : 'Document operation failed. Please try again.';
}

export async function listMyDocuments(): Promise<DocResult<PatientDocumentRow[]>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('list_my_documents');
  if (error) return { ok: false, error: toSafeDocumentError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function hideMyDocument(documentId: string): Promise<DocResult<boolean>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { error } = await supabase.rpc('hide_my_document', { p_document_id: documentId });
  if (error) return { ok: false, error: toSafeDocumentError(error.message) };
  return { ok: true, data: true };
}

export async function listDoctorAccessiblePatients(): Promise<
  DocResult<DoctorAccessiblePatient[]>
> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('list_doctor_accessible_patients');
  if (error) return { ok: false, error: toSafeDocumentError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function listDoctorDocuments(
  patientId?: string,
): Promise<DocResult<DoctorDocumentRow[]>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('list_doctor_documents', {
    p_patient_id: patientId || undefined,
  });
  if (error) return { ok: false, error: toSafeDocumentError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function listDocumentsForStaff(
  patientId?: string,
  limit = 50,
): Promise<DocResult<StaffDocumentRow[]>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('list_documents_for_staff', {
    p_patient_id: patientId || undefined,
    p_limit: limit,
  });
  if (error) return { ok: false, error: toSafeDocumentError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function uploadDocumentSecure(params: {
  file: File;
  patientId: string;
  appointmentId?: string;
  category: string;
  title: string;
  idempotencyKey?: string;
}): Promise<
  DocResult<{ document_id: string; upload_status: string; idempotent_replay?: boolean }>
> {
  if (!supabase || !env.VITE_SUPABASE_URL) {
    return { ok: false, error: 'Document service is not configured.' };
  }

  if (params.file.size <= 0 || params.file.size > MAX_DOCUMENT_BYTES) {
    return { ok: false, error: 'File must be between 1 byte and 10 MB.' };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    return { ok: false, error: 'Please sign in again to upload documents.' };
  }

  const formData = new FormData();
  formData.append('file', params.file);
  formData.append('patient_id', params.patientId);
  if (params.appointmentId) formData.append('appointment_id', params.appointmentId);
  formData.append('category', params.category);
  formData.append('title', params.title.trim());
  if (params.idempotencyKey) formData.append('idempotency_key', params.idempotencyKey);

  try {
    const response = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/document-upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(env.VITE_SUPABASE_ANON_KEY ? { apikey: env.VITE_SUPABASE_ANON_KEY } : {}),
      },
      body: formData,
    });
    const json = (await response.json()) as {
      document_id?: string;
      upload_status?: string;
      idempotent_replay?: boolean;
      error?: string;
    };
    if (!response.ok || !json.document_id) {
      return { ok: false, error: toSafeDocumentError(json.error ?? 'Upload failed.') };
    }
    return {
      ok: true,
      data: {
        document_id: json.document_id,
        upload_status: json.upload_status ?? 'verified',
        idempotent_replay: json.idempotent_replay,
      },
    };
  } catch {
    return { ok: false, error: 'Network error during document upload. Please retry.' };
  }
}

export async function requestSignedDocumentUrl(
  documentId: string,
  mode: 'download' | 'preview' = 'download',
): Promise<DocResult<{ signed_url: string; expires_in_seconds: number; filename: string }>> {
  if (!supabase || !env.VITE_SUPABASE_URL) {
    return { ok: false, error: 'Document service is not configured.' };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    return { ok: false, error: 'Please sign in again to access documents.' };
  }

  try {
    const response = await fetch(
      `${env.VITE_SUPABASE_URL}/functions/v1/get-document-download-url`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          ...(env.VITE_SUPABASE_ANON_KEY ? { apikey: env.VITE_SUPABASE_ANON_KEY } : {}),
        },
        body: JSON.stringify({ document_id: documentId, mode }),
      },
    );
    const json = (await response.json()) as {
      signed_url?: string;
      expires_in_seconds?: number;
      filename?: string;
      error?: string;
    };
    if (!response.ok || !json.signed_url) {
      return { ok: false, error: toSafeDocumentError(json.error ?? 'Access denied.') };
    }
    return {
      ok: true,
      data: {
        signed_url: json.signed_url,
        expires_in_seconds: json.expires_in_seconds ?? 60,
        filename: json.filename ?? 'document',
      },
    };
  } catch {
    return { ok: false, error: 'Unable to retrieve document access link.' };
  }
}
