import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  RefreshCw,
  ShieldCheck,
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
  fetchAvailableSlots,
  formatSlotTime,
  getAlternativeDoctorsForTask,
  proposeReplacementAppointment,
  type AlternativeDoctorOption,
  type AvailableSlot,
} from '@/features/appointments/appointments-api';
import {
  createDoctorLeave,
  DAY_LABELS,
  formatTimeShort,
  listDoctorCredentialChanges,
  listDoctorLeaves,
  listDoctorSchedules,
  listDoctorsForAdmin,
  listResolutionTasks,
  reviewDoctorCredentialChange,
  type AdminDoctorSummary,
  type DoctorCredentialChangeRequest,
  type DoctorLeaveRow,
  type DoctorScheduleRow,
  type ResolutionTaskRow,
} from '@/features/doctors/doctor-management-api';
import { formatReviewTimestamp } from '@/features/identity-review/identity-review-api';

type OpsTab = 'credentials' | 'schedules' | 'tasks';

export function AdminDoctorOperationsPage() {
  const [tab, setTab] = useState<OpsTab>('credentials');
  const [requests, setRequests] = useState<DoctorCredentialChangeRequest[]>([]);
  const [doctors, setDoctors] = useState<AdminDoctorSummary[]>([]);
  const [schedules, setSchedules] = useState<DoctorScheduleRow[]>([]);
  const [leaves, setLeaves] = useState<DoctorLeaveRow[]>([]);
  const [tasks, setTasks] = useState<ResolutionTaskRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [selectedReq, setSelectedReq] = useState<DoctorCredentialChangeRequest | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [notesError, setNotesError] = useState<string | null>(null);
  const [pendingDecision, setPendingDecision] = useState<'approved' | 'rejected' | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Hospital holiday creation
  const [holStart, setHolStart] = useState('');
  const [holEnd, setHolEnd] = useState('');
  const [holReason, setHolReason] = useState('');
  const [savingHol, setSavingHol] = useState(false);

  // Resolution proposal modal
  const [proposalTask, setProposalTask] = useState<ResolutionTaskRow | null>(null);
  const [altDoctors, setAltDoctors] = useState<AlternativeDoctorOption[]>([]);
  const [altDoctorId, setAltDoctorId] = useState('');
  const [altDate, setAltDate] = useState('');
  const [altSlots, setAltSlots] = useState<AvailableSlot[]>([]);
  const [altSlotStart, setAltSlotStart] = useState('');
  const [sendingProposal, setSendingProposal] = useState(false);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    const [rRes, dRes, sRes, lRes, tRes] = await Promise.all([
      listDoctorCredentialChanges(),
      listDoctorsForAdmin(),
      listDoctorSchedules(),
      listDoctorLeaves(),
      listResolutionTasks(),
    ]);
    if (rRes.ok && rRes.data) setRequests(rRes.data);
    if (dRes.ok && dRes.data) setDoctors(dRes.data);
    if (sRes.ok && sRes.data) setSchedules(sRes.data);
    if (lRes.ok && lRes.data) setLeaves(lRes.data);
    if (tRes.ok && tRes.data) setTasks(tRes.data);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handlePrepareDecision = (decision: 'approved' | 'rejected') => {
    setNotesError(null);
    if (decision === 'rejected' && reviewNotes.trim().length < 5) {
      setNotesError('Rejection requires a meaningful comment (at least 5 characters).');
      return;
    }
    setPendingDecision(decision);
  };

  const handleConfirmDecision = async () => {
    if (!selectedReq || !pendingDecision) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await reviewDoctorCredentialChange({
        requestId: selectedReq.id,
        decision: pendingDecision,
        reviewNotes,
      });
      if (!res.ok) {
        setNotesError(res.error ?? 'Review failed.');
        setPendingDecision(null);
        await loadAll();
        return;
      }
      setBanner({
        type: 'success',
        message: `Credential change request ${pendingDecision} for ${selectedReq.doctor_code}.`,
      });
      setSelectedReq(null);
      setReviewNotes('');
      setPendingDecision(null);
      await loadAll();
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenProposal = async (task: ResolutionTaskRow) => {
    setProposalTask(task);
    setAltDoctors([]);
    setAltDoctorId('');
    setAltSlots([]);
    setAltSlotStart('');
    setAltDate(new Date(task.slot_start).toISOString().slice(0, 10));
    const res = await getAlternativeDoctorsForTask(task.id);
    if (res.ok && res.data) {
      setAltDoctors(res.data);
      if (res.data[0]) setAltDoctorId(res.data[0].doctor_id);
    }
  };

  useEffect(() => {
    if (!proposalTask || !altDoctorId || !altDate) return;
    const run = async () => {
      const res = await fetchAvailableSlots({
        doctorId: altDoctorId,
        fromDate: altDate,
        toDate: altDate,
        durationMinutes: proposalTask.duration_minutes,
      });
      setAltSlots(res.ok && res.data ? res.data : []);
      setAltSlotStart('');
    };
    void run();
  }, [proposalTask, altDoctorId, altDate]);

  const handleSendProposal = async () => {
    if (!proposalTask || !altDoctorId || !altSlotStart) return;
    setSendingProposal(true);
    setBanner(null);
    const res = await proposeReplacementAppointment({
      taskId: proposalTask.id,
      proposedDoctorId: altDoctorId,
      proposedSlotStart: altSlotStart,
      durationMinutes: proposalTask.duration_minutes,
    });
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error ?? 'Could not send proposal.' });
    } else {
      setBanner({
        type: 'success',
        message: `Alternative appointment proposal sent for ${proposalTask.appointment_code}. Awaiting explicit patient acceptance.`,
      });
      setProposalTask(null);
      await loadAll();
    }
    setSendingProposal(false);
  };

  const handleCreateHoliday = async (event: FormEvent) => {
    event.preventDefault();
    setBanner(null);
    if (!holStart || !holEnd) {
      setBanner({ type: 'error', message: 'Select holiday start and end date/time.' });
      return;
    }
    setSavingHol(true);
    try {
      const res = await createDoctorLeave({
        startsAt: new Date(holStart).toISOString(),
        endsAt: new Date(holEnd).toISOString(),
        type: 'holiday',
        reason: holReason || 'Hospital Holiday',
      });
      if (!res.ok) {
        setBanner({ type: 'error', message: res.error ?? 'Could not create hospital holiday.' });
        return;
      }
      setHolStart('');
      setHolEnd('');
      setHolReason('');
      setBanner({
        type: 'success',
        message: `Hospital holiday recorded (${res.data?.impacted_appointments_count ?? 0} affected confirmed appointment(s) preserved and queued for resolution).`,
      });
      await loadAll();
    } finally {
      setSavingHol(false);
    }
  };

  const doctorNameById = new Map(doctors.map((d) => [d.id, `${d.full_name} (${d.doctor_code})`]));

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">Admin Portal</Badge>}
        title="Doctor Credentials, Schedules & Leave"
        description="Review sensitive doctor credential change requests, inspect recurring availability and leave, declare hospital holidays, and track open resolution tasks."
        actions={
          <Button
            type="button"
            variant="outline"
            disabled={isLoading}
            onClick={() => void loadAll()}
          >
            <RefreshCw
              className={isLoading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'}
              aria-hidden="true"
            />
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

      <div role="tablist" aria-label="Doctor operations sections" className="flex flex-wrap gap-2">
        <Button
          type="button"
          role="tab"
          aria-selected={tab === 'credentials'}
          variant={tab === 'credentials' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('credentials')}
        >
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          Credential Requests ({requests.filter((r) => r.status === 'pending').length})
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={tab === 'schedules'}
          variant={tab === 'schedules' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('schedules')}
        >
          <CalendarClock className="h-4 w-4" aria-hidden="true" />
          Schedules & Leave
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={tab === 'tasks'}
          variant={tab === 'tasks' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('tasks')}
        >
          <ClipboardList className="h-4 w-4" aria-hidden="true" />
          Resolution Tasks ({tasks.filter((t) => t.status === 'open').length})
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : tab === 'credentials' ? (
        requests.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="h-6 w-6" />}
            title="No doctor credential change requests"
            description="Requests to modify license numbers, qualifications, or specializations appear here."
          />
        ) : (
          <div className="space-y-3">
            {requests.map((r) => (
              <Card key={r.id} className={r.status === 'pending' ? 'border-[#f7d9b5]' : ''}>
                <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      {r.status === 'pending' ? (
                        <Badge variant="warning">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          Pending
                        </Badge>
                      ) : r.status === 'approved' ? (
                        <Badge variant="mint">Approved</Badge>
                      ) : (
                        <Badge variant="destructive">Rejected</Badge>
                      )}
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {r.doctor_code}
                      </Badge>
                      <span className="font-semibold text-primary">{r.doctor_name}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {[
                        r.proposed_license_number ? `Reg: ${r.proposed_license_number}` : null,
                        r.proposed_qualifications ? `Qual: ${r.proposed_qualifications}` : null,
                        r.proposed_specialty ? `Spec: ${r.proposed_specialty}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSelectedReq(r);
                      setReviewNotes('');
                      setNotesError(null);
                      setPendingDecision(null);
                    }}
                  >
                    {r.status === 'pending' ? 'Review request' : 'View details'}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : tab === 'schedules' ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Declare Hospital Holiday</CardTitle>
              <CardDescription>
                Hospital holidays block new bookings for all doctors and preserve existing confirmed
                appointments as resolution tasks.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => void handleCreateHoliday(e)}
                className="grid gap-3 sm:grid-cols-4 sm:items-end"
              >
                <div className="space-y-1">
                  <Label htmlFor="holStart">Start</Label>
                  <Input
                    id="holStart"
                    type="datetime-local"
                    value={holStart}
                    onChange={(e) => setHolStart(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="holEnd">End</Label>
                  <Input
                    id="holEnd"
                    type="datetime-local"
                    value={holEnd}
                    onChange={(e) => setHolEnd(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="holReason">Holiday name</Label>
                  <Input
                    id="holReason"
                    placeholder="e.g., Independence Day"
                    value={holReason}
                    onChange={(e) => setHolReason(e.target.value)}
                  />
                </div>
                <Button type="submit" disabled={savingHol}>
                  Add holiday
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Active Recurring Schedules ({schedules.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {schedules.length === 0 ? (
                <p className="text-sm text-muted-foreground">No active doctor schedule windows.</p>
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {schedules.map((s) => (
                    <li
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <span className="font-medium text-primary">
                        {doctorNameById.get(s.doctor_id) ?? s.doctor_id}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {DAY_LABELS[s.day_of_week]} · {formatTimeShort(s.start_time)}–
                        {formatTimeShort(s.end_time)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Leave & Holiday Entries ({leaves.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {leaves.length === 0 ? (
                <p className="text-sm text-muted-foreground">No leave or holiday records.</p>
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {leaves.map((l) => (
                    <li
                      key={l.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={
                              l.cancelled_at ? 'muted' : l.type === 'holiday' ? 'info' : 'warning'
                            }
                          >
                            {l.type}
                          </Badge>
                          <span className="font-medium text-primary">
                            {l.doctor_name ?? 'Hospital-wide'}
                          </span>
                        </div>
                        {l.reason ? (
                          <p className="text-xs text-muted-foreground">{l.reason}</p>
                        ) : null}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {formatReviewTimestamp(l.starts_at)} → {formatReviewTimestamp(l.ends_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      ) : tasks.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title="No resolution tasks"
          description="Affected confirmed appointments created by doctor leave, deactivation, or holidays appear here without auto-reassignment."
        />
      ) : (
        <div className="space-y-3">
          {tasks.map((t) => (
            <Card key={t.id} className={t.status === 'open' ? 'border-[#f7d9b5]' : ''}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={t.status === 'open' ? 'warning' : 'mint'}>{t.status}</Badge>
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {t.appointment_code}
                    </Badge>
                    <Badge variant="mint" className="font-mono text-[11px]">
                      {t.patient_code}
                    </Badge>
                  </div>
                  <p className="font-medium text-primary">
                    {t.doctor_name} · {t.duration_minutes}m · {t.trigger_type}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatReviewTimestamp(t.slot_start)} — preserved; requires explicit patient
                    acceptance before replacement.
                  </p>
                </div>
                {t.status === 'open' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleOpenProposal(t)}
                  >
                    Propose alternative
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Propose alternative doctor dialog */}
      <Dialog
        open={Boolean(proposalTask)}
        onOpenChange={(o) => !o && !sendingProposal && setProposalTask(null)}
      >
        <DialogContent className="max-w-lg">
          {proposalTask ? (
            <>
              <DialogHeader>
                <DialogTitle>Propose alternative for {proposalTask.appointment_code}</DialogTitle>
                <DialogDescription>
                  Original: {proposalTask.doctor_name} ({proposalTask.duration_minutes}m). Patient
                  must explicitly accept before any appointment moves.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 text-sm">
                <div className="space-y-1">
                  <Label htmlFor="altDoc">Alternative doctor</Label>
                  <select
                    id="altDoc"
                    value={altDoctorId}
                    onChange={(e) => setAltDoctorId(e.target.value)}
                    className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                  >
                    <option value="">Select a matching doctor</option>
                    {altDoctors.map((d) => (
                      <option key={d.doctor_id} value={d.doctor_id}>
                        {d.doctor_name} ({d.specialty} · {d.available_slot_count} open slots)
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="altDate">Date</Label>
                  <Input
                    id="altDate"
                    type="date"
                    value={altDate}
                    onChange={(e) => setAltDate(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {altSlots.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No available slots on this date.
                    </p>
                  ) : (
                    altSlots.map((s) => (
                      <Button
                        key={s.slot_start}
                        type="button"
                        size="sm"
                        variant={altSlotStart === s.slot_start ? 'default' : 'outline'}
                        onClick={() => setAltSlotStart(s.slot_start)}
                      >
                        {formatSlotTime(s.slot_start)}
                      </Button>
                    ))
                  )}
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setProposalTask(null)}>
                  Cancel
                </Button>
                <Button
                  disabled={!altDoctorId || !altSlotStart || sendingProposal}
                  onClick={() => void handleSendProposal()}
                >
                  {sendingProposal ? 'Sending…' : 'Send proposal to patient'}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Credential review dialog */}
      <Dialog
        open={Boolean(selectedReq)}
        onOpenChange={(o) => !o && !submitting && setSelectedReq(null)}
      >
        <DialogContent className="max-w-lg">
          {selectedReq ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  {pendingDecision
                    ? pendingDecision === 'approved'
                      ? 'Confirm credential approval'
                      : 'Confirm credential rejection'
                    : `Credential request — ${selectedReq.doctor_name}`}
                </DialogTitle>
                <DialogDescription>{selectedReq.doctor_code}</DialogDescription>
              </DialogHeader>

              {!pendingDecision ? (
                <div className="space-y-3 text-sm">
                  <div className="space-y-1.5 rounded-lg border border-border bg-background/70 p-3 text-xs">
                    {selectedReq.proposed_license_number ? (
                      <p>
                        Registration #: {selectedReq.current_license_number} →{' '}
                        <span className="font-mono font-semibold text-primary">
                          {selectedReq.proposed_license_number}
                        </span>
                      </p>
                    ) : null}
                    {selectedReq.proposed_qualifications ? (
                      <p>
                        Qualifications: {selectedReq.current_qualifications} →{' '}
                        <span className="font-semibold text-primary">
                          {selectedReq.proposed_qualifications}
                        </span>
                      </p>
                    ) : null}
                    {selectedReq.proposed_specialty ? (
                      <p>
                        Specialization: {selectedReq.current_specialty} →{' '}
                        <span className="font-semibold text-primary">
                          {selectedReq.proposed_specialty}
                        </span>
                      </p>
                    ) : null}
                    <p className="text-muted-foreground">Reason: {selectedReq.reason ?? '—'}</p>
                  </div>

                  {selectedReq.status === 'pending' ? (
                    <div className="space-y-1">
                      <Label htmlFor="admCredNotes">Review comment (required to reject)</Label>
                      <textarea
                        id="admCredNotes"
                        rows={3}
                        value={reviewNotes}
                        onChange={(e) => {
                          setReviewNotes(e.target.value);
                          setNotesError(null);
                        }}
                        className="flex w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                      />
                      {notesError ? <p className="text-xs text-[#9b1c1c]">{notesError}</p> : null}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Reviewed by {selectedReq.reviewer_name ?? 'Admin'}
                      {selectedReq.review_notes ? ` — ${selectedReq.review_notes}` : ''}
                    </p>
                  )}

                  <DialogFooter>
                    <Button variant="outline" onClick={() => setSelectedReq(null)}>
                      Close
                    </Button>
                    {selectedReq.status === 'pending' ? (
                      <>
                        <Button
                          variant="outline"
                          className="border-[#f3c6c2] text-[#9b1c1c]"
                          onClick={() => handlePrepareDecision('rejected')}
                        >
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          Reject
                        </Button>
                        <Button onClick={() => handlePrepareDecision('approved')}>
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Approve
                        </Button>
                      </>
                    ) : null}
                  </DialogFooter>
                </div>
              ) : (
                <div className="space-y-4 text-sm">
                  <p className="text-muted-foreground">
                    Confirm {pendingDecision} decision for{' '}
                    <span className="font-semibold text-foreground">{selectedReq.doctor_code}</span>
                    ?
                  </p>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      disabled={submitting}
                      onClick={() => setPendingDecision(null)}
                    >
                      Back
                    </Button>
                    <Button disabled={submitting} onClick={() => void handleConfirmDecision()}>
                      {submitting ? 'Saving…' : 'Confirm decision'}
                    </Button>
                  </DialogFooter>
                </div>
              )}
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
