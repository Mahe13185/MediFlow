import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, RefreshCw, RotateCcw } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import {
  fetchNotificationSummaryAdmin,
  listNotificationsForAdmin,
  retryNotificationAdmin,
  type NotificationMonitorRow,
  type NotificationSummary,
} from '@/features/admin/admin-api';
import { formatSlotDateTime } from '@/features/appointments/appointments-api';

const STATUS_FILTERS = [
  { key: '', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'retry_scheduled', label: 'Retry Scheduled' },
  { key: 'processing', label: 'Processing' },
  { key: 'sent', label: 'Sent' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'delayed', label: 'Delayed' },
  { key: 'bounced', label: 'Bounced' },
  { key: 'failed', label: 'Failed' },
  { key: 'permanently_failed', label: 'Permanently Failed' },
  { key: 'cancelled', label: 'Cancelled' },
] as const;

function notificationBadgeVariant(
  status: string,
): 'mint' | 'accent' | 'warning' | 'destructive' | 'muted' | 'outline' {
  if (status === 'delivered') return 'mint';
  if (status === 'sent' || status === 'processing') return 'accent';
  if (status === 'pending' || status === 'retry_scheduled' || status === 'delayed') {
    return 'warning';
  }
  if (
    status === 'failed' ||
    status === 'permanently_failed' ||
    status === 'bounced' ||
    status === 'complained'
  ) {
    return 'destructive';
  }
  return 'muted';
}

export function AdminNotificationsPage() {
  const [summary, setSummary] = useState<NotificationSummary | null>(null);
  const [rows, setRows] = useState<NotificationMonitorRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [retryTarget, setRetryTarget] = useState<NotificationMonitorRow | null>(null);
  const [retryBusy, setRetryBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const load = useCallback(async (filter: string) => {
    setIsLoading(true);
    const [sumRes, listRes] = await Promise.all([
      fetchNotificationSummaryAdmin(),
      listNotificationsForAdmin(filter || undefined, 50),
    ]);
    if (sumRes.ok && sumRes.data) setSummary(sumRes.data);
    if (listRes.ok && listRes.data) {
      setRows(listRes.data);
    } else {
      setBanner({ type: 'error', message: listRes.error ?? 'Unable to load notifications.' });
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load(statusFilter);
  }, [load, statusFilter]);

  const handleConfirmRetry = async () => {
    if (!retryTarget) return;
    setRetryBusy(true);
    setBanner(null);
    const res = await retryNotificationAdmin(retryTarget.id);
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error ?? 'Manual retry failed.' });
    } else {
      setBanner({
        type: 'success',
        message: `Notification ${retryTarget.template_key} queued for retry and audited.`,
      });
      setRetryTarget(null);
      await load(statusFilter);
    }
    setRetryBusy(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">Admin Portal</Badge>}
        title="Notification Health"
        description="Monitor transactional email outbox status, delivery errors, and trigger audited manual retries. Email bodies and medical details are never displayed."
        actions={
          <Button variant="outline" onClick={() => void load(statusFilter)}>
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

      {summary ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Total Outbox"
            value={String(summary.total)}
            helper={`${summary.cancelled} cancelled`}
            icon={<Activity className="h-5 w-5" />}
          />
          <StatCard
            label="Queued / Retrying"
            value={String(summary.pending + summary.retry_scheduled + summary.processing)}
            helper={`${summary.pending} pending · ${summary.retry_scheduled} retrying`}
          />
          <StatCard
            label="Sent / Delivered"
            value={String(summary.sent + summary.delivered)}
            helper={`${summary.delivered} delivered · ${summary.delayed} delayed`}
          />
          <StatCard
            label="Needs Attention"
            value={String(
              summary.failed + summary.permanently_failed + summary.bounced + summary.complained,
            )}
            helper={`${summary.permanently_failed} perm. failed · ${summary.bounced} bounced`}
          />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="notifStatusFilter" className="text-sm font-medium text-foreground">
          Status filter
        </label>
        <select
          id="notifStatusFilter"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-input bg-card px-3 text-sm"
        >
          {STATUS_FILTERS.map((f) => (
            <option key={f.key || 'all'} value={f.key}>
              {f.label}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <Skeleton className="h-56 w-full rounded-xl" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Activity className="h-6 w-6" />}
          title="No notifications match this filter"
          description="Transactional emails queued by appointments, onboarding, and identity reviews appear here."
        />
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-border bg-secondary/45 text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Template</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Attempts</th>
                  <th className="px-4 py-3">Error Summary</th>
                  <th className="px-4 py-3">Scheduled</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => {
                  const canRetry = ['failed', 'permanently_failed', 'bounced'].includes(r.status);
                  return (
                    <tr key={r.id} className="hover:bg-background/60">
                      <td className="px-4 py-3">
                        <Badge variant={notificationBadgeVariant(r.status)}>
                          {r.status.replaceAll('_', ' ')}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-primary">{r.template_key}</td>
                      <td className="px-4 py-3 text-xs text-foreground">{r.recipient_email}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {r.attempt_count}/{r.max_attempts}
                      </td>
                      <td className="max-w-[240px] truncate px-4 py-3 text-xs text-muted-foreground">
                        {r.last_error ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                        {formatSlotDateTime(r.scheduled_for)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canRetry ? (
                          <Button size="sm" variant="outline" onClick={() => setRetryTarget(r)}>
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            Retry
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Dialog open={Boolean(retryTarget)} onOpenChange={(o) => !o && setRetryTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Retry notification?</DialogTitle>
            <DialogDescription>
              Re-queue <span className="font-mono">{retryTarget?.template_key}</span> for{' '}
              {retryTarget?.recipient_email}. Attempts will reset to 0 and this action will be
              recorded in the immutable audit log.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRetryTarget(null)}>
              Cancel
            </Button>
            <Button disabled={retryBusy} onClick={() => void handleConfirmRetry()}>
              {retryBusy ? 'Queueing…' : 'Confirm retry'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
