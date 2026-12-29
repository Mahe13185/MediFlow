import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { PhaseNotice } from '@/components/shared/phase-notice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { formatSlotDateTime } from '@/features/appointments/appointments-api';
import {
  ALLOWED_EXTENSIONS,
  DOCUMENT_CATEGORIES,
  formatDocumentCategory,
  formatFileSize,
  listDoctorAccessiblePatients,
  listDoctorDocuments,
  requestSignedDocumentUrl,
  uploadDocumentSecure,
  type DoctorAccessiblePatient,
  type DoctorDocumentRow,
} from '@/features/documents/documents-api';

export function DoctorDocumentsPage() {
  const [patients, setPatients] = useState<DoctorAccessiblePatient[]>([]);
  const [docs, setDocs] = useState<DoctorDocumentRow[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('prescription');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [downloadBusyId, setDownloadBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    const [pRes, dRes] = await Promise.all([listDoctorAccessiblePatients(), listDoctorDocuments()]);
    if (pRes.ok && pRes.data) {
      setPatients(pRes.data);
      if (pRes.data.length > 0 && !selectedPatientId) {
        setSelectedPatientId(pRes.data[0]!.patient_id);
      }
    }
    if (dRes.ok && dRes.data) setDocs(dRes.data);
    else
      setBanner({ type: 'error', message: dRes.error ?? 'Unable to load authorized documents.' });
    setIsLoading(false);
  }, [selectedPatientId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId || !file) {
      setBanner({ type: 'error', message: 'Select an authorized patient and file.' });
      return;
    }
    const patObj = patients.find((p) => p.patient_id === selectedPatientId);
    setUploading(true);
    setBanner(null);
    const res = await uploadDocumentSecure({
      file,
      patientId: selectedPatientId,
      appointmentId: patObj?.latest_appointment_id,
      category,
      title,
      idempotencyKey: crypto.randomUUID(),
    });
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error ?? 'Upload failed.' });
    } else {
      setBanner({
        type: 'success',
        message: 'Consultation document stored securely and audited.',
      });
      setTitle('');
      setFile(null);
      await load();
    }
    setUploading(false);
  };

  const handleDownload = async (doc: DoctorDocumentRow) => {
    setDownloadBusyId(doc.id);
    setBanner(null);
    const res = await requestSignedDocumentUrl(doc.id, 'download');
    if (!res.ok || !res.data) {
      setBanner({ type: 'error', message: res.error ?? 'Access denied.' });
    } else {
      window.open(res.data.signed_url, '_blank', 'noopener,noreferrer');
    }
    setDownloadBusyId(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">Doctor Portal</Badge>}
        title="Authorized Patient Documents"
        description="View and upload consultation-related documents strictly for patients under active care or within the configured post-consultation window."
        actions={
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      <PhaseNotice message="Access after a completed consultation is denied automatically when the hospital's post-consultation access window is unset or expired." />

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

      {patients.length > 0 ? (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2 text-primary">
              <Upload className="h-5 w-5" aria-hidden="true" />
              <CardTitle className="text-lg">Upload Consultation Document</CardTitle>
            </div>
            <CardDescription>PDF, JPG, JPEG, or PNG up to 10 MB.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleUpload(e)} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="docPatient">Authorized patient *</Label>
                <select
                  id="docPatient"
                  value={selectedPatientId}
                  onChange={(e) => setSelectedPatientId(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                >
                  {patients.map((p) => (
                    <option key={p.patient_id} value={p.patient_id}>
                      {p.full_legal_name} ({p.patient_code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="docCat">Category</Label>
                <select
                  id="docCat"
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
                <Label htmlFor="docTitle">Document title *</Label>
                <Input
                  id="docTitle"
                  required
                  placeholder="e.g. Consultation Summary"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="docFile">File *</Label>
                <Input
                  id="docFile"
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
                      Uploading…
                    </>
                  ) : (
                    'Upload document'
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Authorized Documents ({docs.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-40 w-full rounded-xl" />
          ) : docs.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="No authorized patient documents"
              description="Documents appear only for patients with active appointments or inside the configured post-consultation window."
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
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {d.patient_code}
                      </Badge>
                      {d.appointment_code ? (
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {d.appointment_code}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="font-semibold text-primary">
                      {d.title} — <span className="font-normal">{d.patient_name}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {d.original_filename} · {formatFileSize(d.file_size_bytes)} ·{' '}
                      {formatSlotDateTime(d.created_at)} IST
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={downloadBusyId === d.id}
                    onClick={() => void handleDownload(d)}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {downloadBusyId === d.id ? 'Preparing…' : 'Download'}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
