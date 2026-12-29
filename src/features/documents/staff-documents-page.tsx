import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Download, FileText, Lock, RefreshCw } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatSlotDateTime } from '@/features/appointments/appointments-api';
import {
  formatDocumentCategory,
  formatFileSize,
  listDocumentsForStaff,
  requestSignedDocumentUrl,
  type StaffDocumentRow,
} from '@/features/documents/documents-api';

interface StaffDocumentsPageProps {
  portalLabel: string;
  mode: 'helpdesk' | 'admin';
}

export function StaffDocumentsPage({ portalLabel, mode }: StaffDocumentsPageProps) {
  const [docs, setDocs] = useState<StaffDocumentRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const res = await listDocumentsForStaff(undefined, 50);
    if (!res.ok) setError(res.error ?? 'Unable to load documents.');
    else setDocs(res.data ?? []);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDownload = async (doc: StaffDocumentRow) => {
    setBusyId(doc.id);
    setError(null);
    const res = await requestSignedDocumentUrl(doc.id, 'download');
    if (!res.ok || !res.data) {
      setError(res.error ?? 'Access denied.');
    } else {
      window.open(res.data.signed_url, '_blank', 'noopener,noreferrer');
    }
    setBusyId(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">{portalLabel}</Badge>}
        title={mode === 'admin' ? 'Document Metadata Oversight' : 'Patient-Uploaded Documents'}
        description={
          mode === 'admin'
            ? 'Operational metadata oversight only. Admin accounts do not have download access to medical document contents by default.'
            : 'View and download verified patient-uploaded documents for legitimate support assistance. Every access is recorded in the immutable audit log.'
        }
        actions={
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {isLoading ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : docs.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No documents found"
          description={
            mode === 'admin'
              ? 'Uploaded document metadata records will appear here.'
              : 'Visible patient-uploaded documents will appear here.'
          }
        />
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full min-w-[740px] text-left text-sm">
              <thead className="border-b border-border bg-secondary/45 text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Patient ID</th>
                  <th className="px-4 py-3">Title / Category</th>
                  <th className="px-4 py-3">Type & Size</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Uploaded (IST)</th>
                  <th className="px-4 py-3 text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {docs.map((d) => (
                  <tr key={d.id} className="hover:bg-background/60">
                    <td className="px-4 py-3 font-mono text-xs text-primary">{d.patient_code}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{d.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDocumentCategory(d.category)} · {d.document_source}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {d.mime_type} · {formatFileSize(d.file_size_bytes)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={d.upload_status === 'verified' ? 'mint' : 'warning'}>
                          {d.upload_status}
                        </Badge>
                        {d.removed_at ? <Badge variant="muted">Hidden</Badge> : null}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                      {formatSlotDateTime(d.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {mode === 'admin' ? (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Metadata only
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === d.id}
                          onClick={() => void handleDownload(d)}
                        >
                          <Download className="h-4 w-4" aria-hidden="true" />
                          {busyId === d.id ? 'Opening…' : 'Download'}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
