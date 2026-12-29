import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, RefreshCw, ShieldCheck } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { listAuditLogsAdmin, type AuditLogRow } from '@/features/admin/admin-api';
import { formatSlotDateTime } from '@/features/appointments/appointments-api';

const PAGE_SIZE = 25;

export function AdminAuditLogsPage() {
  const [rows, setRows] = useState<AuditLogRow[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [entityFilter, setEntityFilter] = useState('');
  const [page, setPage] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const res = await listAuditLogsAdmin({
      action: actionFilter || undefined,
      actorRole: roleFilter || undefined,
      entityType: entityFilter || undefined,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    });
    if (!res.ok) {
      setError(res.error ?? 'Unable to load audit logs.');
      setRows([]);
    } else {
      setRows(res.data ?? []);
    }
    setIsLoading(false);
  }, [actionFilter, roleFilter, entityFilter, page]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">Admin Portal · Read-Only</Badge>}
        title="Audit Logs"
        description="Append-only security and governance ledger. Records cannot be edited or deleted through any role or API."
        actions={
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      <Card>
        <CardContent className="grid gap-4 p-4 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="auditActionFilter">Action contains</Label>
            <Input
              id="auditActionFilter"
              placeholder="e.g. appointment., hospital_settings"
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(0);
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="auditRoleFilter">Actor role</Label>
            <select
              id="auditRoleFilter"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(0);
              }}
              className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="">All roles</option>
              <option value="admin">Admin</option>
              <option value="receptionist">Help Desk</option>
              <option value="doctor">Doctor</option>
              <option value="patient">Patient</option>
              <option value="system">System</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="auditEntityFilter">Entity type</Label>
            <select
              id="auditEntityFilter"
              value={entityFilter}
              onChange={(e) => {
                setEntityFilter(e.target.value);
                setPage(0);
              }}
              className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="">All entities</option>
              <option value="appointment">Appointment</option>
              <option value="patient">Patient</option>
              <option value="doctor">Doctor</option>
              <option value="doctor_application">Doctor Application</option>
              <option value="notification">Notification</option>
              <option value="hospital_settings">Hospital Settings</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : isLoading ? (
        <Skeleton className="h-56 w-full rounded-xl" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-6 w-6" />}
          title="No matching audit entries"
          description="Try widening your filter criteria or check page 1."
        />
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-border bg-secondary/45 text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Timestamp (IST)</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-background/60">
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                      {formatSlotDateTime(r.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-0.5">
                        <p className="text-xs font-medium text-foreground">
                          {r.actor_name ?? 'System / Anonymous'}
                        </p>
                        <Badge variant="outline" className="text-[10px]">
                          {r.actor_role}
                        </Badge>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-primary">{r.action}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {r.entity_type}
                      {r.entity_id ? (
                        <span className="block font-mono text-[10px]">
                          {r.entity_id.slice(0, 8)}…
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-foreground">{r.summary ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          Page {page + 1} (showing up to {PAGE_SIZE} entries)
        </span>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Previous
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={rows.length < PAGE_SIZE}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
