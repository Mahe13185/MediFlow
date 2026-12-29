import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Eye,
  Loader2,
  RefreshCw,
  Stethoscope,
  XCircle,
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
  appointmentBadgeVariant,
  bookAppointment,
  cancelAppointment,
  fetchAvailableSlots,
  fetchPublicDoctors,
  formatAppointmentStatusLabel,
  formatSlotDateTime,
  formatSlotTime,
  getAppointmentDetails,
  listMyAppointments,
  listMyResolutionProposals,
  rescheduleAppointment,
  respondToReplacementProposal,
  type AppointmentDetailPayload,
  type AvailableSlot,
  type PatientAppointmentRow,
  type PublicDoctor,
  type ResolutionProposalRow,
} from '@/features/appointments/appointments-api';
import { useAuth } from '@/features/auth/use-auth';
import {
  fetchActiveDepartments,
  type PublicDepartment,
} from '@/features/doctors/doctor-onboarding-api';

function defaultDatePlusDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function PatientAppointmentsPage() {
  const { account } = useAuth();
  const [departments, setDepartments] = useState<PublicDepartment[]>([]);
  const [doctors, setDoctors] = useState<PublicDoctor[]>([]);
  const [appointments, setAppointments] = useState<PatientAppointmentRow[]>([]);
  const [proposals, setProposals] = useState<ResolutionProposalRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Booking flow state
  const [deptFilter, setDeptFilter] = useState('');
  const [selectedDoctor, setSelectedDoctor] = useState<PublicDoctor | null>(null);
  const [duration, setDuration] = useState<number>(30);
  const [slotDate, setSlotDate] = useState<string>(defaultDatePlusDays(2));
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);
  const [reasonForVisit, setReasonForVisit] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);

  // Details dialog
  const [detailPayload, setDetailPayload] = useState<AppointmentDetailPayload | null>(null);
  // Cancel dialog
  const [cancelTarget, setCancelTarget] = useState<PatientAppointmentRow | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  // Reschedule dialog
  const [reschedTarget, setReschedTarget] = useState<PatientAppointmentRow | null>(null);
  const [reschedDate, setReschedDate] = useState<string>(defaultDatePlusDays(3));
  const [reschedSlots, setReschedSlots] = useState<AvailableSlot[]>([]);
  const [reschedLoadingSlots, setReschedLoadingSlots] = useState(false);
  const [reschedSlotsError, setReschedSlotsError] = useState<string | null>(null);
  const [reschedSlot, setReschedSlot] = useState<AvailableSlot | null>(null);
  const [reschedBusy, setReschedBusy] = useState(false);
  // Proposal confirmation & response
  const [proposalConfirm, setProposalConfirm] = useState<{
    proposal: ResolutionProposalRow;
    accept: boolean;
  } | null>(null);
  const [proposalBusyId, setProposalBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    const [dRes, docRes, aRes, pRes] = await Promise.all([
      fetchActiveDepartments(),
      fetchPublicDoctors(),
      listMyAppointments(),
      listMyResolutionProposals(),
    ]);
    if (dRes.ok && dRes.data) setDepartments(dRes.data);
    if (docRes.ok && docRes.data) setDoctors(docRes.data);
    if (aRes.ok && aRes.data) setAppointments(aRes.data);
    if (pRes.ok && pRes.data) setProposals(pRes.data);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadSlots = useCallback(async (docId: string, date: string, dur: number) => {
    setLoadingSlots(true);
    setSelectedSlot(null);
    const res = await fetchAvailableSlots({
      doctorId: docId,
      fromDate: date,
      toDate: date,
      durationMinutes: dur,
    });
    if (res.ok && res.data) {
      setSlots(res.data);
    } else {
      setSlots([]);
    }
    setLoadingSlots(false);
  }, []);

  useEffect(() => {
    if (selectedDoctor && slotDate) {
      void loadSlots(selectedDoctor.id, slotDate, duration);
    }
  }, [selectedDoctor, slotDate, duration, loadSlots]);

  useEffect(() => {
    if (!reschedTarget || !reschedDate) return;
    let active = true;
    const run = async () => {
      setReschedLoadingSlots(true);
      setReschedSlotsError(null);
      const res = await fetchAvailableSlots({
        doctorId: reschedTarget.doctor_id,
        fromDate: reschedDate,
        toDate: reschedDate,
        durationMinutes: reschedTarget.duration_minutes,
      });
      if (!active) return;
      if (res.ok && res.data) {
        setReschedSlots(res.data);
      } else {
        setReschedSlots([]);
        setReschedSlotsError(res.error ?? 'Unable to load slots for the selected date.');
      }
      setReschedSlot(null);
      setReschedLoadingSlots(false);
    };
    void run();
    return () => {
      active = false;
    };
  }, [reschedTarget, reschedDate]);

  const handleConfirmBook = async () => {
    if (!selectedDoctor || !selectedSlot || !account?.patient_id) return;
    setBookingBusy(true);
    setBanner(null);
    try {
      const res = await bookAppointment({
        doctorId: selectedDoctor.id,
        slotStart: selectedSlot.slot_start,
        durationMinutes: duration,
        patientId: account.patient_id,
        reason: reasonForVisit,
      });
      if (!res.ok || !res.data) {
        setBanner({ type: 'error', message: res.error ?? 'Booking failed.' });
        return;
      }
      setBanner({
        type: 'success',
        message: `Appointment ${res.data.appointment_code} is confirmed automatically. A confirmation email has been queued for your verified address.`,
      });
      setSelectedSlot(null);
      setReasonForVisit('');
      await Promise.all([loadAll(), loadSlots(selectedDoctor.id, slotDate, duration)]);
    } finally {
      setBookingBusy(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelBusy(true);
    setBanner(null);
    try {
      const res = await cancelAppointment({
        appointmentId: cancelTarget.id,
        reason: cancelReason || 'Cancelled by patient',
      });
      if (!res.ok) {
        setBanner({ type: 'error', message: res.error ?? 'Cancellation failed.' });
        return;
      }
      setBanner({
        type: 'success',
        message: `Appointment ${cancelTarget.appointment_code} cancelled. Pending reminders were suppressed and notifications queued.`,
      });
      setCancelTarget(null);
      setCancelReason('');
      await loadAll();
    } finally {
      setCancelBusy(false);
    }
  };

  const handleConfirmReschedule = async () => {
    if (!reschedTarget || !reschedSlot) return;
    setReschedBusy(true);
    setBanner(null);
    try {
      const res = await rescheduleAppointment({
        appointmentId: reschedTarget.id,
        newSlotStart: reschedSlot.slot_start,
        durationMinutes: reschedTarget.duration_minutes,
        reason: 'Rescheduled by patient',
      });
      if (!res.ok || !res.data) {
        setBanner({ type: 'error', message: res.error ?? 'Reschedule failed.' });
        return;
      }
      setBanner({
        type: 'success',
        message: `Rescheduled cleanly to ${res.data.appointment_code}. Previous appointment history is preserved.`,
      });
      setReschedTarget(null);
      setReschedSlot(null);
      await loadAll();
    } finally {
      setReschedBusy(false);
    }
  };

  const handleRespondProposal = async (taskId: string, accept: boolean) => {
    setProposalBusyId(taskId);
    setBanner(null);
    try {
      const res = await respondToReplacementProposal({
        taskId,
        accept,
        note: accept ? 'Accepted proposed replacement' : 'Declined — please assist manually',
      });
      if (!res.ok) {
        setBanner({ type: 'error', message: res.error ?? 'Could not record response.' });
        return;
      }
      setBanner({
        type: 'success',
        message: accept
          ? `Replacement confirmed (${res.data?.new_appointment_code ?? 'new appointment'}).`
          : 'Proposal declined. Your original appointment stays preserved for Help Desk/Admin manual assistance.',
      });
      setProposalConfirm(null);
      await loadAll();
    } finally {
      setProposalBusyId(null);
    }
  };

  const handleViewDetails = async (appointmentId: string) => {
    const res = await getAppointmentDetails(appointmentId);
    if (res.ok && res.data) {
      setDetailPayload(res.data);
    } else {
      setBanner({ type: 'error', message: res.error ?? 'Unable to load details.' });
    }
  };

  const filteredDoctors = doctors.filter((d) => !deptFilter || d.department_id === deptFilter);
  const deptNameById = new Map(departments.map((d) => [d.id, d.name]));
  const pendingProposals = proposals.filter((p) => p.status === 'proposal_pending_patient');
  const nowMs = Date.now();
  const upcoming = appointments.filter(
    (a) =>
      ['confirmed', 'checked_in', 'in_consultation'].includes(a.status) &&
      new Date(a.slot_end).getTime() >= nowMs,
  );
  const history = appointments.filter((a) => !upcoming.some((u) => u.id === a.id));

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge={<Badge variant="mint">Patient Appointments</Badge>}
        title="Book & Manage Appointments"
        description="Select an active doctor, pick a server-verified available slot, and manage upcoming or historical appointments."
        actions={
          <Button type="button" variant="outline" onClick={() => void loadAll()}>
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

      {/* Pending replacement proposals awaiting explicit patient decision */}
      {pendingProposals.length > 0 ? (
        <Card className="border-[#f7d9b5] bg-[#fef4e6]/50">
          <CardHeader>
            <CardTitle className="text-base text-[#8a3a06]">
              Alternative Appointment Proposal Pending Your Approval
            </CardTitle>
            <CardDescription>
              No appointment is ever moved without your explicit acceptance.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {pendingProposals.map((p) => (
              <div
                key={p.task_id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[#f7d9b5] bg-white p-4 text-sm sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <p className="font-semibold text-primary">
                    {p.appointment_code}: {p.original_doctor_name} → {p.proposed_doctor_name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Proposed slot: {formatSlotDateTime(p.proposed_slot_start)} (
                    {p.proposed_duration_minutes}m)
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={proposalBusyId === p.task_id}
                    onClick={() => setProposalConfirm({ proposal: p, accept: false })}
                  >
                    Decline
                  </Button>
                  <Button
                    size="sm"
                    disabled={proposalBusyId === p.task_id}
                    onClick={() => setProposalConfirm({ proposal: p, accept: true })}
                  >
                    Accept replacement
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* Book Appointment */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-primary">
            <CalendarPlus className="h-5 w-5" aria-hidden="true" />
            <CardTitle className="text-lg">Book a New Appointment</CardTitle>
          </div>
          <CardDescription>
            Slots are computed authoritatively by PostgreSQL (1h min lead, 30-day max horizon,
            buffers & leave respected). Registration numbers are kept private.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            <Label htmlFor="deptFilter">Department</Label>
            <select
              id="deptFilter"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="h-9 rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {filteredDoctors.length === 0 ? (
            <EmptyState
              icon={<Stethoscope className="h-6 w-6" />}
              title="No active doctors available"
              description="Approved doctors accepting bookings will appear here."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredDoctors.map((doc) => {
                const isSelected = selectedDoctor?.id === doc.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedDoctor(doc);
                      const firstDur = doc.offered_durations_minutes[0] ?? 30;
                      setDuration(firstDur);
                    }}
                    className={`rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                      isSelected
                        ? 'border-primary bg-secondary/50'
                        : 'border-border bg-card hover:border-primary/50'
                    }`}
                  >
                    <p className="font-semibold text-primary">{doc.full_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {doc.specialty} · {deptNameById.get(doc.department_id) ?? 'General'}
                    </p>
                    <p className="mt-1 text-xs text-foreground">
                      {doc.qualifications} · {doc.experience_years} yrs exp
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Durations: {doc.offered_durations_minutes.map((m) => `${m}m`).join(', ')}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {selectedDoctor ? (
            <div className="space-y-4 rounded-xl border border-border bg-background/70 p-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="bookDate">Appointment date</Label>
                  <Input
                    id="bookDate"
                    type="date"
                    min={defaultDatePlusDays(0)}
                    max={defaultDatePlusDays(30)}
                    value={slotDate}
                    onChange={(e) => setSlotDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="bookDuration">Duration</Label>
                  <select
                    id="bookDuration"
                    value={String(duration)}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                  >
                    {selectedDoctor.offered_durations_minutes.map((m) => (
                      <option key={m} value={String(m)}>
                        {m} minutes
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="visitReason">Reason (optional)</Label>
                  <Input
                    id="visitReason"
                    value={reasonForVisit}
                    onChange={(e) => setReasonForVisit(e.target.value)}
                    placeholder="Brief visit reason"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Available slots ({selectedDoctor.full_name})
                </p>
                {loadingSlots ? (
                  <p className="text-sm text-muted-foreground">Checking availability…</p>
                ) : slots.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No available slots on this date. Try another open day (Mon–Sat).
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {slots.map((s) => {
                      const active = selectedSlot?.slot_start === s.slot_start;
                      return (
                        <Button
                          key={s.slot_start}
                          type="button"
                          size="sm"
                          aria-pressed={active}
                          variant={active ? 'default' : 'outline'}
                          onClick={() => setSelectedSlot(s)}
                        >
                          {formatSlotTime(s.slot_start)}
                        </Button>
                      );
                    })}
                  </div>
                )}
              </div>

              {selectedSlot ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                  <p className="text-sm font-medium text-primary">
                    Selected: {formatSlotDateTime(selectedSlot.slot_start)} ({duration}m)
                  </p>
                  <Button
                    type="button"
                    disabled={bookingBusy}
                    onClick={() => void handleConfirmBook()}
                  >
                    {bookingBusy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Confirming…
                      </>
                    ) : (
                      'Confirm booking'
                    )}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Upcoming Appointments */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Upcoming Appointments ({upcoming.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {upcoming.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="h-6 w-6" />}
              title="No upcoming appointments"
              description="Booked consultations appear here automatically once confirmed."
            />
          ) : (
            <ul className="divide-y divide-border">
              {upcoming.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-col justify-between gap-3 py-4 text-sm sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={appointmentBadgeVariant(a.status)}>
                        {formatAppointmentStatusLabel(a.status)}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {a.appointment_code}
                      </Badge>
                      {a.requires_reassignment ? (
                        <Badge variant="warning">Needs reassignment</Badge>
                      ) : null}
                    </div>
                    <p className="font-semibold text-primary">
                      {a.doctor_name} · {a.department_name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatSlotDateTime(a.slot_start)} IST ({a.duration_minutes}m)
                      {a.status === 'confirmed'
                        ? ` · Reschedules used: ${a.chain_reschedule_count}/2`
                        : ''}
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
                          variant="outline"
                          onClick={() => {
                            setReschedTarget(a);
                            setReschedDate(defaultDatePlusDays(3));
                          }}
                        >
                          Reschedule
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-[#f3c6c2] text-[#9b1c1c]"
                          onClick={() => setCancelTarget(a)}
                        >
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          Cancel
                        </Button>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Appointment History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Appointment History ({history.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No historical appointments yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {history.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={appointmentBadgeVariant(a.status)}>
                        {formatAppointmentStatusLabel(a.status)}
                      </Badge>
                      <span className="font-mono text-xs text-muted-foreground">
                        {a.appointment_code}
                      </span>
                    </div>
                    <p className="font-medium text-primary">
                      {a.doctor_name} — {formatSlotDateTime(a.slot_start)}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => void handleViewDetails(a.id)}>
                    Details
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Cancel Dialog */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel appointment {cancelTarget?.appointment_code}?</DialogTitle>
            <DialogDescription>
              Cancellations are permitted up to 6 hours before your appointment. Historical records
              remain preserved.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="cancelReason">Reason (optional)</Label>
            <Input
              id="cancelReason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelTarget(null)}>
              Keep appointment
            </Button>
            <Button
              disabled={cancelBusy}
              className="bg-[#9b1c1c] text-white hover:bg-[#7f1616]"
              onClick={() => void handleConfirmCancel()}
            >
              {cancelBusy ? 'Cancelling…' : 'Confirm cancellation'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reschedule Dialog */}
      <Dialog open={Boolean(reschedTarget)} onOpenChange={(o) => !o && setReschedTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Reschedule {reschedTarget?.appointment_code}</DialogTitle>
            <DialogDescription>
              Maximum 2 patient-initiated reschedules across an appointment chain (up to 6 hours
              before the slot).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="reschedDate">New date</Label>
              <Input
                id="reschedDate"
                type="date"
                min={defaultDatePlusDays(0)}
                max={defaultDatePlusDays(30)}
                value={reschedDate}
                onChange={(e) => setReschedDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Available slots (IST / Asia/Kolkata)
              </p>
              {reschedLoadingSlots ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Checking availability…
                </p>
              ) : reschedSlotsError ? (
                <p className="text-sm text-[#9b1c1c]" role="alert">
                  {reschedSlotsError}
                </p>
              ) : reschedSlots.length === 0 ? (
                <p className="text-sm text-muted-foreground">No available slots on this date.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {reschedSlots.map((s) => {
                    const active = reschedSlot?.slot_start === s.slot_start;
                    return (
                      <Button
                        key={s.slot_start}
                        size="sm"
                        aria-pressed={active}
                        variant={active ? 'default' : 'outline'}
                        onClick={() => setReschedSlot(s)}
                      >
                        {formatSlotTime(s.slot_start)}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReschedTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={!reschedSlot || reschedBusy}
              onClick={() => void handleConfirmReschedule()}
            >
              {reschedBusy ? 'Rescheduling…' : 'Confirm reschedule'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Details & Timeline Dialog */}
      <Dialog open={Boolean(detailPayload)} onOpenChange={(o) => !o && setDetailPayload(null)}>
        <DialogContent className="max-w-lg">
          {detailPayload ? (
            <>
              <DialogHeader>
                <DialogTitle>{detailPayload.appointment.appointment_code}</DialogTitle>
                <DialogDescription>
                  {detailPayload.appointment.doctor_name} ·{' '}
                  {detailPayload.appointment.department_name}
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
                {detailPayload.appointment.cancellation_reason ? (
                  <p className="rounded-lg bg-[#fef1f0] px-3 py-2 text-xs text-[#9b1c1c]">
                    Cancellation reason: {detailPayload.appointment.cancellation_reason}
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

      {/* Replacement Proposal Confirmation Dialog */}
      <Dialog open={Boolean(proposalConfirm)} onOpenChange={(o) => !o && setProposalConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {proposalConfirm?.accept
                ? 'Accept replacement appointment?'
                : 'Decline replacement proposal?'}
            </DialogTitle>
            <DialogDescription>
              {proposalConfirm?.accept
                ? `Your appointment ${proposalConfirm.proposal.appointment_code} will move to ${proposalConfirm.proposal.proposed_doctor_name} on ${formatSlotDateTime(proposalConfirm.proposal.proposed_slot_start)} IST.`
                : `Your original appointment ${proposalConfirm?.proposal.appointment_code ?? ''} will remain preserved and sent to Help Desk/Admin staff for manual assistance.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setProposalConfirm(null)}>
              Go back
            </Button>
            <Button
              disabled={!proposalConfirm || proposalBusyId === proposalConfirm.proposal.task_id}
              className={
                proposalConfirm?.accept ? undefined : 'bg-[#9b1c1c] text-white hover:bg-[#7f1616]'
              }
              onClick={() =>
                proposalConfirm &&
                void handleRespondProposal(proposalConfirm.proposal.task_id, proposalConfirm.accept)
              }
            >
              {proposalConfirm?.accept ? 'Confirm acceptance' : 'Confirm decline'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
