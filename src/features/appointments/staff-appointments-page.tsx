import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardList, Eye, RefreshCw, XCircle } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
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
  appointmentBadgeVariant,
  cancelAppointment,
  formatAppointmentStatusLabel,
  formatSlotDateTime,
  getAppointmentDetails,
  listStaffAppointments,
  transitionAppointmentStatus,
  type AppointmentDetailPayload,
  type StaffAppointmentRow,
} from '@/features/appointments/appointments-api';

interface StaffAppointmentsPageProps {
  portalLabel: string;
}

type StaffFilter = 'active' | 'reassignment' | 'history' | 'all';

export function StaffAppointmentsPage({ portalLabel }: StaffAppointmentsPageProps) {
  const [appointments, setAppointments] = useState<StaffAppointmentRow[]>([]);
  const [filter, setFilter] = useState<StaffFilter>('active');
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<StaffAppointmentRow | null>(null);
  const [detailPayload, setDetailPayload] = useState<AppointmentDetailPayload | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    const res = await listStaffAppointments();
    if (res.ok && res.data) {
      setAppointments(res.data);
    } else {
      setBanner({ type: 'error', message: res.error ?? 'Unable to load appointments.' });
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCheckIn = async (id: string, code: string) => {
    setBusyId(id);
    setBanner(null);
    const res = await transitionAppointmentStatus({ appointmentId: id, newStatus: 'checked_in' });
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error ?? 'Check-in failed.' });
    } else {
      setBanner({ type: 'success', message: `Checked in ${code}.` });
      await load();
    }
    setBusyId(null);
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setBusyId(cancelTarget.id);
    setBanner(null);
    const res = await cancelAppointment({
      appointmentId: cancelTarget.id,
      reason: 'Staff-assisted cancellation',
    });
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error ?? 'Cancellation failed.' });
    } else {
      setBanner({
        type: 'success',
        message: `Cancelled ${cancelTarget.appointment_code}. Notifications queued.`,
      });
      setCancelTarget(null);
      await load();
    }
    setBusyId(null);
  };

  const handleViewDetails = async (id: string) => {
    const res = await getAppointmentDetails(id);
    if (res.ok && res.data) setDetailPayload(res.data);
    else setBanner({ type: 'error', message: res.error ?? 'Unable to load details.' });
  };

  const filtered = useMemo(() => {
    if (filter === 'active') {
      return appointments.filter((a) =>
        ['confirmed', 'checked_in', 'in_consultation'].includes(a.status),
      );
    }
    if (filter === 'reassignment') {
      return appointments.filter((a) => a.requires_reassignment && a.status === 'confirmed');
    }
    if (filter === 'history') {
      return appointments.filter((a) =>
        ['completed', 'no_show', 'cancelled', 'rescheduled'].includes(a.status),
      );
    }
    return appointments;
  }, [appointments, filter]);

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">{portalLabel}</Badge>}
        title="Appointment Operations"
        description="Manually check in patients and assist with cancellations or reassignments while preserving full appointment history."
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
              : 'flex items-start gap-2 rounded-xl border border-[#c5e6dc] bg-secondary px-4 py-3 text-sm text-primary'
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

      <div
        role="tablist"
        aria-label="Filter appointments"
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        {(
          [
            { key: 'active', label: 'Active Queue' },
            { key: 'reassignment', label: 'Needs Reassignment' },
            { key: 'history', label: 'History' },
            { key: 'all', label: 'All' },
          ] as const
        ).map((tab) => (
          <Button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={filter === tab.key}
            size="sm"
            variant={filter === tab.key ? 'default' : 'outline'}
            onClick={() => setFilter(tab.key)}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {isLoading ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title="No appointments match this filter"
          description="Hospital appointments matching the selected filter will appear here."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((a) => (
            <Card key={a.id}>
              <CardContent className="flex flex-col justify-between gap-3 p-4 text-sm sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={appointmentBadgeVariant(a.status)}>
                      {formatAppointmentStatusLabel(a.status)}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {a.appointment_code}
                    </Badge>
                    <Badge variant="mint" className="font-mono text-[11px]">
                      {a.patient_code}
                    </Badge>
                    {a.requires_reassignment ? (
                      <Badge variant="warning">Needs reassignment</Badge>
                    ) : null}
                  </div>
                  <p className="font-semibold text-primary">
                    {a.patient_name} → {a.doctor_name} ({a.department_name})
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatSlotDateTime(a.slot_start)} IST ({a.duration_minutes}m)
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" onClick={() => void handleViewDetails(a.id)}>
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    Details
                  </Button>
                  {a.status === 'confirmed' ? (
                    <>
                      <Button
                        size="sm"
                        disabled={busyId === a.id}
                        onClick={() => void handleCheckIn(a.id, a.appointment_code)}
                      >
                        Check in
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-[#f3c6c2] text-[#9b1c1c]"
                        disabled={busyId === a.id}
                        onClick={() => setCancelTarget(a)}
                      >
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        Cancel
                      </Button>
                    </>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={Boolean(cancelTarget)} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel {cancelTarget?.appointment_code}?</DialogTitle>
            <DialogDescription>
              This cancels the appointment immediately, suppresses pending reminders, and queues
              notifications to relevant parties with email addresses.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelTarget(null)}>
              Keep appointment
            </Button>
            <Button
              disabled={!cancelTarget || busyId === cancelTarget.id}
              className="bg-[#9b1c1c] text-white hover:bg-[#7f1616]"
              onClick={() => void handleConfirmCancel()}
            >
              Confirm cancellation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(detailPayload)} onOpenChange={(o) => !o && setDetailPayload(null)}>
        <DialogContent className="max-w-lg">
          {detailPayload ? (
            <>
              <DialogHeader>
                <DialogTitle>{detailPayload.appointment.appointment_code}</DialogTitle>
                <DialogDescription>
                  {detailPayload.appointment.patient_name} ({detailPayload.appointment.patient_code}
                  ) → {detailPayload.appointment.doctor_name}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                <p>
                  Status:{' '}
                  <Badge variant={appointmentBadgeVariant(detailPayload.appointment.status)}>
                    {formatAppointmentStatusLabel(detailPayload.appointment.status)}
                  </Badge>
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatSlotDateTime(detailPayload.appointment.slot_start)} IST (
                  {detailPayload.appointment.duration_minutes}m)
                </p>
                <div className="space-y-1.5 border-t border-border pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Immutable Event History
                  </p>
                  <ul className="space-y-1 text-xs">
                    {detailPayload.events.map((ev) => (
                      <li key={ev.id} className="text-muted-foreground">
                        <span className="font-semibold text-foreground">{ev.event_type}</span> (
                        {ev.actor_role}) — {formatSlotDateTime(ev.created_at)} IST
                        {ev.reason ? ` · ${ev.reason}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
