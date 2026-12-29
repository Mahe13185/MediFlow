import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, Loader2, RefreshCw, Stethoscope } from 'lucide-react';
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
  formatAppointmentStatusLabel,
  formatSlotDateTime,
  getAppointmentDetails,
  listDoctorAppointments,
  transitionAppointmentStatus,
  type AppointmentDetailPayload,
  type DoctorAppointmentRow,
} from '@/features/appointments/appointments-api';

type ConsultFilter = 'today' | 'upcoming' | 'history' | 'all';

function toIstDateKey(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function DoctorAppointmentsPage() {
  const [appointments, setAppointments] = useState<DoctorAppointmentRow[]>([]);
  const [filter, setFilter] = useState<ConsultFilter>('upcoming');
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [detailPayload, setDetailPayload] = useState<AppointmentDetailPayload | null>(null);
  const [noShowTarget, setNoShowTarget] = useState<DoctorAppointmentRow | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    const res = await listDoctorAppointments();
    if (res.ok && res.data) {
      setAppointments(res.data);
    } else {
      setBanner({ type: 'error', message: res.error ?? 'Unable to load consultations.' });
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTransition = async (
    id: string,
    newStatus: 'in_consultation' | 'completed' | 'no_show',
  ) => {
    setBusyId(id);
    setBanner(null);
    const res = await transitionAppointmentStatus({ appointmentId: id, newStatus });
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error ?? 'Status transition failed.' });
    } else {
      setBanner({
        type: 'success',
        message: `Appointment updated to ${formatAppointmentStatusLabel(newStatus)}.`,
      });
      setNoShowTarget(null);
      await load();
    }
    setBusyId(null);
  };

  const handleViewDetails = async (appointmentId: string) => {
    const res = await getAppointmentDetails(appointmentId);
    if (res.ok && res.data) {
      setDetailPayload(res.data);
    } else {
      setBanner({ type: 'error', message: res.error ?? 'Unable to load appointment details.' });
    }
  };

  const todayIst = toIstDateKey(new Date());
  const counts = useMemo(() => {
    const today = appointments.filter((a) => toIstDateKey(a.slot_start) === todayIst).length;
    const upcoming = appointments.filter((a) =>
      ['confirmed', 'checked_in', 'in_consultation'].includes(a.status),
    ).length;
    const history = appointments.filter((a) =>
      ['completed', 'no_show', 'cancelled', 'rescheduled'].includes(a.status),
    ).length;
    return { today, upcoming, history, all: appointments.length };
  }, [appointments, todayIst]);

  const filtered = useMemo(() => {
    if (filter === 'today') {
      return appointments.filter((a) => toIstDateKey(a.slot_start) === todayIst);
    }
    if (filter === 'upcoming') {
      return appointments.filter((a) =>
        ['confirmed', 'checked_in', 'in_consultation'].includes(a.status),
      );
    }
    if (filter === 'history') {
      return appointments.filter((a) =>
        ['completed', 'no_show', 'cancelled', 'rescheduled'].includes(a.status),
      );
    }
    return appointments;
  }, [appointments, filter, todayIst]);

  const tabs: Array<{ key: ConsultFilter; label: string; count: number }> = [
    { key: 'today', label: 'Today', count: counts.today },
    { key: 'upcoming', label: 'Active Queue', count: counts.upcoming },
    { key: 'history', label: 'History', count: counts.history },
    { key: 'all', label: 'All', count: counts.all },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">Doctor Portal</Badge>}
        title="Assigned Consultations"
        description="Only appointments assigned to you appear here. All times are in IST (Asia/Kolkata). Start consultations and mark completed or no-show manually."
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

      {/* Filter tabs */}
      <div
        role="tablist"
        aria-label="Filter assigned consultations"
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        {tabs.map((tab) => {
          const active = filter === tab.key;
          return (
            <Button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              size="sm"
              variant={active ? 'default' : 'outline'}
              onClick={() => setFilter(tab.key)}
            >
              {tab.label}
              <span
                className={
                  active
                    ? 'ml-1.5 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px]'
                    : 'ml-1.5 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] text-primary'
                }
              >
                {tab.count}
              </span>
            </Button>
          );
        })}
      </div>

      {isLoading ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Stethoscope className="h-6 w-6" />}
          title={
            filter === 'today'
              ? 'No consultations scheduled today'
              : 'No matching assigned appointments'
          }
          description="Confirmed patient bookings assigned to you will appear here."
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
                      <Badge variant="warning">Pending reassignment</Badge>
                    ) : null}
                  </div>
                  <p className="font-semibold text-primary">{a.patient_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatSlotDateTime(a.slot_start)} IST ({a.duration_minutes}m)
                    {a.reason_for_visit ? ` · ${a.reason_for_visit}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" onClick={() => void handleViewDetails(a.id)}>
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    Details
                  </Button>
                  {a.status === 'confirmed' || a.status === 'checked_in' ? (
                    <>
                      <Button
                        size="sm"
                        disabled={busyId === a.id}
                        onClick={() => void handleTransition(a.id, 'in_consultation')}
                      >
                        {busyId === a.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : null}
                        Start consultation
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === a.id}
                        onClick={() => setNoShowTarget(a)}
                      >
                        Mark no-show
                      </Button>
                    </>
                  ) : null}
                  {a.status === 'in_consultation' ? (
                    <Button
                      size="sm"
                      disabled={busyId === a.id}
                      onClick={() => void handleTransition(a.id, 'completed')}
                    >
                      {busyId === a.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : null}
                      Mark completed
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* No-show Confirmation Dialog */}
      <Dialog open={Boolean(noShowTarget)} onOpenChange={(o) => !o && setNoShowTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark {noShowTarget?.appointment_code} as no-show?</DialogTitle>
            <DialogDescription>
              This records that {noShowTarget?.patient_name ?? 'the patient'} did not attend the
              scheduled consultation on{' '}
              {noShowTarget ? formatSlotDateTime(noShowTarget.slot_start) : ''} IST. This transition
              is audited.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNoShowTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={!noShowTarget || busyId === noShowTarget.id}
              className="bg-[#9b1c1c] text-white hover:bg-[#7f1616]"
              onClick={() => noShowTarget && void handleTransition(noShowTarget.id, 'no_show')}
            >
              Confirm no-show
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Details & Event History Dialog */}
      <Dialog open={Boolean(detailPayload)} onOpenChange={(o) => !o && setDetailPayload(null)}>
        <DialogContent className="max-w-lg">
          {detailPayload ? (
            <>
              <DialogHeader>
                <DialogTitle>{detailPayload.appointment.appointment_code}</DialogTitle>
                <DialogDescription>
                  {detailPayload.appointment.patient_name} ({detailPayload.appointment.patient_code}
                  )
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
                  {detailPayload.appointment.duration_minutes}m ·{' '}
                  {detailPayload.appointment.buffer_minutes_snapshot}m buffer)
                </p>
                {detailPayload.appointment.reason_for_visit ? (
                  <p className="rounded-lg bg-secondary/50 px-3 py-2 text-xs text-foreground">
                    Visit reason: {detailPayload.appointment.reason_for_visit}
                  </p>
                ) : null}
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
