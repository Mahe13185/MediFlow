import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  EyeOff,
  FileText,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  listMyAppointments,
  formatSlotDateTime,
  type PatientAppointmentRow,
} from '@/features/appointments/appointments-api';
import { useAuth } from '@/features/auth/use-auth';
import {
  ALLOWED_EXTENSIONS,
  DOCUMENT_CATEGORIES,
  formatDocumentCategory,
  formatFileSize,
  hideMyDocument,
  listMyDocuments,
  requestSignedDocumentUrl,
  uploadDocumentSecure,
  type PatientDocumentRow,
} from '@/features/documents/documents-api';

export function PatientDocumentsPage() {
  const { account } = useAuth();
  const [docs, setDocs] = useState<PatientDocumentRow[]>([]);
  const [appointments, setAppointments] = useState<PatientAppointmentRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('lab_report');
  const [appointmentId, setAppointmentId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const [hideTarget, setHideTarget] = useState<PatientDocumentRow | null>(null);
  const [hideBusy, setHideBusy] = useState(false);
  const [downloadBusyId, setDownloadBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    const [dRes, aRes] = await Promise.all([listMyDocuments(), listMyAppointments()]);
    if (dRes.ok && dRes.data) setDocs(dRes.data);
    else setBanner({ type: 'error', message: dRes.error ?? 'Unable to load documents.' });
    if (aRes.ok && aRes.data) setAppointments(aRes.data);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!account?.patient_id || !file) {
      setBanner({ type: 'error', message: 'Please select a PDF, JPG, JPEG, or PNG file.' });
      return;
    }
    if (title.trim().length < 2) {
      setBanner({ type: 'error', message: 'Enter a document title (at least 2 characters).' });
      return;
    }

    setUploading(true);
    setBanner(null);
    const res = await uploadDocumentSecure({
      file,
      patientId: account.patient_id,
      appointmentId: appointmentId || undefined,
      category,
      title,
      idempotencyKey: crypto.randomUUID(),
    });
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error ?? 'Upload failed.' });
    } else {
      setBanner({
        type: 'success',
        message: 'Document validated and uploaded securely to private storage.',
      });
      setTitle('');
      setAppointmentId('');
      setFile(null);
      await load();
    }
    setUploading(false);
  };

  const handleDownload = async (doc: PatientDocumentRow) => {
    setDownloadBusyId(doc.id);
    setBanner(null);
    const res = await requestSignedDocumentUrl(doc.id, 'download');
    if (!res.ok || !res.data) {
      setBanner({ type: 'error', message: res.error ?? 'Could not open document.' });
    } else {
      // Open short-lived 60s signed URL directly without persisting or logging it
      window.open(res.data.signed_url, '_blank', 'noopener,noreferrer');
    }
    setDownloadBusyId(null);
  };

  const handleConfirmHide = async () => {
    if (!hideTarget) return;
    setHideBusy(true);
    const res = await hideMyDocument(hideTarget.id);
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error ?? 'Could not hide document.' });
    } else {
      setBanner({
        type: 'success',
        message: `"${hideTarget.title}" was hidden from your list. The underlying record remains securely preserved.`,
      });
      setHideTarget(null);
      await load();
    }
    setHideBusy(false);
  };

  return (
    <div className="space-y-8">
      <PageHeader
        badge={<Badge variant="mint">Patient Portal</Badge>}
        title="My Medical Documents"
        description="Upload PDF, JPG, JPEG, or PNG documents (up to 10 MB each). Files are stored privately and accessed exclusively via short-lived 60-second links."
        actions={
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      {banner ? (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={
            banner.type === 'error'
              ? 'flex items-start gap-2 rounded-xl border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]'
              : 'flex items-start gap-2 rounded-xl border border-[#DFE3F0] bg-secondary px-4 py-3 text-sm text-primary'
          }
        >
          {banner.type === 'error' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{banner.message}</span>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-primary">
            <Upload className="h-5 w-5" aria-hidden="true" />
            <CardTitle className="text-lg">Upload a Medical History Document</CardTitle>
          </div>
          <CardDescription>
            Server-side checks verify actual file headers (magic bytes), MIME type, and size limit.
            Note: format checks are not malware scanning.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleUpload(e)} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="patDocTitle">Document title *</Label>
              <Input
                id="patDocTitle"
                required
                placeholder="e.g. Blood Test Report"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="patDocCategory">Category</Label>
              <select
                id="patDocCategory"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                {DOCUMENT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="patDocAppt">Link to appointment (optional)</Label>
              <select
                id="patDocAppt"
                value={appointmentId}
                onChange={(e) => setAppointmentId(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="">No specific appointment</option>
                {appointments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.appointment_code} — {a.doctor_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="patDocFile">File (PDF, JPG, PNG · max 10 MB) *</Label>
              <Input
                id="patDocFile"
                type="file"
                accept={ALLOWED_EXTENSIONS}
                required
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={uploading || !file}>
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Validating & uploading…
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Upload securely
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">My Documents ({docs.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-40 w-full rounded-xl" />
          ) : docs.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="No documents uploaded yet"
              description="Upload your medical history reports or scans above to keep them organized for consultations."
            />
          ) : (
            <ul className="divide-y divide-border">
              {docs.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-col justify-between gap-3 py-4 text-sm sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="mint">{formatDocumentCategory(d.category)}</Badge>
                      <Badge variant="outline" className="text-[10px]">
                        {d.document_source === 'consultation' ? 'Doctor upload' : 'Patient upload'}
                      </Badge>
                      {d.appointment_code ? (
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {d.appointment_code}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="font-semibold text-primary">{d.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {d.original_filename} · {formatFileSize(d.file_size_bytes)} ·{' '}
                      {formatSlotDateTime(d.created_at)} IST
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={downloadBusyId === d.id}
                      onClick={() => void handleDownload(d)}
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      {downloadBusyId === d.id ? 'Preparing…' : 'Download'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-muted-foreground"
                      onClick={() => setHideTarget(d)}
                    >
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                      Hide
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(hideTarget)} onOpenChange={(o) => !o && setHideTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hide &ldquo;{hideTarget?.title}&rdquo;?</DialogTitle>
            <DialogDescription>
              This hides the document from your visible list without permanently deleting the
              underlying file. This action is recorded in the audit log.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setHideTarget(null)}>
              Cancel
            </Button>
            <Button disabled={hideBusy} onClick={() => void handleConfirmHide()}>
              {hideBusy ? 'Hiding…' : 'Confirm hide'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
