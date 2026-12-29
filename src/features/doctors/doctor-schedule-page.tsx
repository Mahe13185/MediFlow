import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  Loader2,
  PencilLine,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  cancelDoctorLeave,
  createDoctorLeave,
  createDoctorSchedule,
  DAY_LABELS,
  fetchMyDoctorProfile,
  formatTimeShort,
  listDoctorLeaves,
  listDoctorSchedules,
  updateDoctorSchedule,
  type DoctorLeaveRow,
  type DoctorProfileData,
  type DoctorScheduleRow,
} from '@/features/doctors/doctor-management-api';
import { formatReviewTimestamp } from '@/features/identity-review/identity-review-api';

const OPEN_DAYS = [1, 2, 3, 4, 5, 6] as const;

export function DoctorSchedulePage() {
  const [profile, setProfile] = useState<DoctorProfileData | null>(null);
  const [schedules, setSchedules] = useState<DoctorScheduleRow[]>([]);
  const [leaves, setLeaves] = useState<DoctorLeaveRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [dayOfWeek, setDayOfWeek] = useState('1');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('13:00');
  const [schedFeedback, setSchedFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [savingSched, setSavingSched] = useState(false);

  const [editingSchedId, setEditingSchedId] = useState<string | null>(null);
  const [editStartTime, setEditStartTime] = useState('');
  const [editEndTime, setEditEndTime] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [leaveType, setLeaveType] = useState<'leave' | 'blocked' | 'emergency' | 'break'>('leave');
  const [leaveStart, setLeaveStart] = useState('');
  const [leaveEnd, setLeaveEnd] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveFeedback, setLeaveFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [savingLeave, setSavingLeave] = useState(false);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    const [pRes, sRes, lRes] = await Promise.all([
      fetchMyDoctorProfile(),
      listDoctorSchedules(),
      listDoctorLeaves(),
    ]);
    if (pRes.ok && pRes.data) setProfile(pRes.data);
    if (sRes.ok && sRes.data) setSchedules(sRes.data);
    if (lRes.ok && lRes.data) setLeaves(lRes.data);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAddSchedule = async (event: FormEvent) => {
    event.preventDefault();
    setSchedFeedback(null);
    setSavingSched(true);
    try {
      const res = await createDoctorSchedule({
        dayOfWeek: Number(dayOfWeek),
        startTime,
        endTime,
      });
      if (!res.ok) {
        setSchedFeedback({ type: 'error', message: res.error ?? 'Could not add schedule window.' });
        return;
      }
      setSchedFeedback({
        type: 'success',
        message: 'Schedule window added within hospital operating hours.',
      });
      await loadAll();
    } finally {
      setSavingSched(false);
    }
  };

  const handleStartEdit = (sched: DoctorScheduleRow) => {
    setEditingSchedId(sched.id);
    setEditStartTime(formatTimeShort(sched.start_time));
    setEditEndTime(formatTimeShort(sched.end_time));
    setSchedFeedback(null);
  };

  const handleSaveEdit = async (sched: DoctorScheduleRow) => {
    setSchedFeedback(null);
    setSavingEdit(true);
    try {
      const res = await updateDoctorSchedule({
        scheduleId: sched.id,
        startTime: editStartTime,
        endTime: editEndTime,
        isActive: true,
      });
      if (!res.ok) {
        setSchedFeedback({
          type: 'error',
          message: res.error ?? 'Could not update schedule window.',
        });
        return;
      }
      setEditingSchedId(null);
      setSchedFeedback({
        type: 'success',
        message: 'Schedule window updated safely.',
      });
      await loadAll();
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRemoveSchedule = async (sched: DoctorScheduleRow) => {
    setSchedFeedback(null);
    const res = await updateDoctorSchedule({
      scheduleId: sched.id,
      startTime: formatTimeShort(sched.start_time),
      endTime: formatTimeShort(sched.end_time),
      isActive: false,
    });
    if (!res.ok) {
      setSchedFeedback({
        type: 'error',
        message: res.error ?? 'Could not remove schedule window.',
      });
      return;
    }
    setSchedFeedback({ type: 'success', message: 'Schedule window removed safely.' });
    await loadAll();
  };

  const handleSubmitLeave = async (event: FormEvent) => {
    event.preventDefault();
    setLeaveFeedback(null);
    if (!leaveStart || !leaveEnd) {
      setLeaveFeedback({ type: 'error', message: 'Select both start and end date/time.' });
      return;
    }

    setSavingLeave(true);
    try {
      const res = await createDoctorLeave({
        startsAt: new Date(leaveStart).toISOString(),
        endsAt: new Date(leaveEnd).toISOString(),
        type: leaveType,
        reason: leaveReason,
      });
      if (!res.ok) {
        setLeaveFeedback({ type: 'error', message: res.error ?? 'Could not submit leave.' });
        return;
      }
      const impacted = res.data?.impacted_appointments_count ?? 0;
      setLeaveReason('');
      setLeaveStart('');
      setLeaveEnd('');
      setLeaveFeedback({
        type: 'success',
        message:
          impacted > 0
            ? `Leave recorded. ${impacted} existing confirmed appointment(s) were preserved, flagged for Admin resolution, and affected patients were queued for notification.`
            : 'Leave recorded. New bookings are blocked during this window.',
      });
      await loadAll();
    } finally {
      setSavingLeave(false);
    }
  };

  const handleCancelLeave = async (leaveId: string) => {
    setLeaveFeedback(null);
    const res = await cancelDoctorLeave(leaveId);
    if (!res.ok) {
      setLeaveFeedback({ type: 'error', message: res.error ?? 'Could not cancel leave.' });
      return;
    }
    setLeaveFeedback({ type: 'success', message: 'Unavailability entry cancelled.' });
    await loadAll();
  };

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
        badge={<Badge variant="mint">Doctor Scheduling</Badge>}
        title="Schedule & Leave Management"
        description={
          profile
            ? `Central hours: Mon–Sat, ${formatTimeShort(profile.operating_start_time)}–${formatTimeShort(profile.operating_end_time)} (${profile.slot_grid_minutes}-min grid, Sundays & holidays closed). Add multiple windows on a day to configure breaks.`
            : 'Manage recurring working windows and leave.'
        }
        actions={
          <Button asChild variant="outline">
            <Link to="/doctor">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to workspace
            </Link>
          </Button>
        }
      />

      {/* Recurring Schedules */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-primary">
            <CalendarClock className="h-5 w-5" aria-hidden="true" />
            <CardTitle className="text-lg">Recurring Weekly Availability</CardTitle>
          </div>
          <CardDescription>
            Split a day into multiple non-overlapping windows (e.g., 09:00–13:00 and 14:00–18:00) to
            add breaks. Removals or edits conflicting with confirmed appointments are blocked.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {schedFeedback ? (
            <div
              role={schedFeedback.type === 'error' ? 'alert' : 'status'}
              className={
                schedFeedback.type === 'error'
                  ? 'flex items-start gap-2 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]'
                  : 'flex items-start gap-2 rounded-lg border border-[#c5e6dc] bg-secondary px-4 py-3 text-sm text-primary'
              }
            >
              {schedFeedback.type === 'error' ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{schedFeedback.message}</span>
            </div>
          ) : null}

          <form
            onSubmit={(e) => void handleAddSchedule(e)}
            className="grid gap-4 rounded-xl border border-border bg-background/60 p-4 sm:grid-cols-4 sm:items-end"
          >
            <div className="space-y-1.5">
              <Label htmlFor="schedDay">Working day</Label>
              <select
                id="schedDay"
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {OPEN_DAYS.map((d) => (
                  <option key={d} value={String(d)}>
                    {DAY_LABELS[d]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="schedStart">Start time</Label>
              <Input
                id="schedStart"
                type="time"
                step={900}
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="schedEnd">End time</Label>
              <Input
                id="schedEnd"
                type="time"
                step={900}
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={savingSched}>
              {savingSched ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="h-4 w-4" aria-hidden="true" />
              )}
              Add window
            </Button>
          </form>

          {schedules.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="h-6 w-6" />}
              title="No active schedule windows"
              description="Add working days and hours above so patients can discover your bookable slots."
            />
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {schedules.map((s) => {
                const isEditing = editingSchedId === s.id;
                return (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <Badge variant="mint">
                        {DAY_LABELS[s.day_of_week] ?? `Day ${s.day_of_week}`}
                      </Badge>
                      {isEditing ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            aria-label="Edit start time"
                            type="time"
                            step={900}
                            className="h-8 w-28"
                            value={editStartTime}
                            onChange={(e) => setEditStartTime(e.target.value)}
                          />
                          <span className="text-muted-foreground">–</span>
                          <Input
                            aria-label="Edit end time"
                            type="time"
                            step={900}
                            className="h-8 w-28"
                            value={editEndTime}
                            onChange={(e) => setEditEndTime(e.target.value)}
                          />
                        </div>
                      ) : (
                        <span className="font-mono font-semibold text-primary">
                          {formatTimeShort(s.start_time)} – {formatTimeShort(s.end_time)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {isEditing ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            disabled={savingEdit}
                            onClick={() => void handleSaveEdit(s)}
                          >
                            {savingEdit ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            Save
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={savingEdit}
                            onClick={() => setEditingSchedId(null)}
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleStartEdit(s)}
                          >
                            <PencilLine className="h-4 w-4" aria-hidden="true" />
                            Edit
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-[#9b1c1c] hover:bg-[#fef1f0]"
                            onClick={() => void handleRemoveSchedule(s)}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            Remove
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Leave & Unavailability */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Leave & Unavailability</CardTitle>
          <CardDescription>
            Submit full-day or partial-day leave. New bookings are blocked immediately while
            existing confirmed appointments are preserved for Admin/Help Desk resolution.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {leaveFeedback ? (
            <div
              role={leaveFeedback.type === 'error' ? 'alert' : 'status'}
              className={
                leaveFeedback.type === 'error'
                  ? 'flex items-start gap-2 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]'
                  : 'flex items-start gap-2 rounded-lg border border-[#c5e6dc] bg-secondary px-4 py-3 text-sm text-primary'
              }
            >
              {leaveFeedback.type === 'error' ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{leaveFeedback.message}</span>
            </div>
          ) : null}

          <form
            onSubmit={(e) => void handleSubmitLeave(e)}
            className="space-y-4 rounded-xl border border-border bg-background/60 p-4"
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="leaveType">Type</Label>
                <select
                  id="leaveType"
                  value={leaveType}
                  onChange={(e) =>
                    setLeaveType(e.target.value as 'leave' | 'blocked' | 'emergency' | 'break')
                  }
                  className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="leave">Leave</option>
                  <option value="blocked">Blocked time</option>
                  <option value="emergency">Emergency absence</option>
                  <option value="break">Special break</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="leaveStart">Start date & time *</Label>
                <Input
                  id="leaveStart"
                  type="datetime-local"
                  value={leaveStart}
                  onChange={(e) => setLeaveStart(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="leaveEnd">End date & time *</Label>
                <Input
                  id="leaveEnd"
                  type="datetime-local"
                  value={leaveEnd}
                  onChange={(e) => setLeaveEnd(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="leaveReason">Reason / description (optional)</Label>
              <Input
                id="leaveReason"
                value={leaveReason}
                onChange={(e) => setLeaveReason(e.target.value)}
                placeholder="e.g., Medical conference or planned time off"
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" disabled={savingLeave}>
                {savingLeave ? 'Recording…' : 'Submit unavailability'}
              </Button>
            </div>
          </form>

          {leaves.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
              No leave or unavailability entries recorded.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {leaves.map((l) => (
                <li
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          l.cancelled_at ? 'muted' : l.type === 'holiday' ? 'info' : 'warning'
                        }
                      >
                        {l.type}
                      </Badge>
                      {l.cancelled_at ? <Badge variant="muted">Cancelled</Badge> : null}
                      <span className="font-medium text-foreground">
                        {formatReviewTimestamp(l.starts_at)} → {formatReviewTimestamp(l.ends_at)}
                      </span>
                    </div>
                    {l.reason ? <p className="text-xs text-muted-foreground">{l.reason}</p> : null}
                  </div>
                  {!l.cancelled_at && l.doctor_id ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleCancelLeave(l.id)}
                    >
                      Cancel
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
