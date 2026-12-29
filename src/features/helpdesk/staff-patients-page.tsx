import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  Loader2,
  Search,
  UserPlus,
  Users,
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
  fetchPatientAppointmentsForStaff,
  registerWalkinPatient,
  searchPatientsForStaff,
  walkinPatientSchema,
  type StaffPatientAppointmentRow,
  type StaffPatientRow,
} from '@/features/admin/admin-api';
import {
  appointmentBadgeVariant,
  bookAppointment,
  cancelAppointment,
  fetchAvailableSlots,
  fetchPublicDoctors,
  formatAppointmentStatusLabel,
  formatSlotDateTime,
  formatSlotTime,
  type AvailableSlot,
  type PublicDoctor,
} from '@/features/appointments/appointments-api';

interface StaffPatientsPageProps {
  portalLabel: string;
}

function defaultDatePlusDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function StaffPatientsPage({ portalLabel }: StaffPatientsPageProps) {
  const [query, setQuery] = useState('');
  const [patients, setPatients] = useState<StaffPatientRow[]>([]);
  const [selected, setSelected] = useState<StaffPatientRow | null>(null);
  const [appts, setAppts] = useState<StaffPatientAppointmentRow[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingAppts, setLoadingAppts] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Walk-in registration modal
  const [walkinOpen, setWalkinOpen] = useState(false);
  const [wName, setWName] = useState('');
  const [wDob, setWDob] = useState('');
  const [wMobile, setWMobile] = useState('');
  const [wEmail, setWEmail] = useState('');
  const [wGender, setWGender] = useState('');
  const [wBlood, setWBlood] = useState('');
  const [wError, setWError] = useState<string | null>(null);
  const [wBusy, setWBusy] = useState(false);

  // Assisted booking modal
  const [bookOpen, setBookOpen] = useState(false);
  const [doctors, setDoctors] = useState<PublicDoctor[]>([]);
  const [bookDocId, setBookDocId] = useState('');
  const [bookDate, setBookDate] = useState(defaultDatePlusDays(2));
  const [bookDuration, setBookDuration] = useState(30);
  const [bookSlots, setBookSlots] = useState<AvailableSlot[]>([]);
  const [bookSlot, setBookSlot] = useState<AvailableSlot | null>(null);
  const [bookBusy, setBookBusy] = useState(false);

  // Cancel confirmation
  const [cancelTarget, setCancelTarget] = useState<StaffPatientAppointmentRow | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  const runSearch = useCallback(async (q: string) => {
    setLoadingList(true);
    const res = await searchPatientsForStaff(q, 25);
    if (res.ok && res.data) {
      setPatients(res.data);
    } else {
      setBanner({ type: 'error', message: res.error ?? 'Patient lookup failed.' });
    }
    setLoadingList(false);
  }, []);

  useEffect(() => {
    void runSearch('');
  }, [runSearch]);

  const loadPatientAppointments = useCallback(async (patientId: string) => {
    setLoadingAppts(true);
    const res = await fetchPatientAppointmentsForStaff(patientId);
    if (res.ok && res.data) setAppts(res.data);
    else setAppts([]);
    setLoadingAppts(false);
  }, []);

  const handleSelectPatient = (p: StaffPatientRow) => {
    setSelected(p);
    void loadPatientAppointments(p.id);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(query);
  };

  const handleWalkinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setWError(null);
    const payload = {
      fullLegalName: wName,
      dateOfBirth: wDob,
      mobileNumber: wMobile,
      email: wEmail.trim() || undefined,
      gender: wGender || undefined,
      bloodGroup: wBlood || undefined,
    };
    const parsed = walkinPatientSchema.safeParse(payload);
    if (!parsed.success) {
      setWError(parsed.error.issues[0]?.message ?? 'Please check patient details.');
      return;
    }

    setWBusy(true);
    const res = await registerWalkinPatient(parsed.data);
    if (!res.ok || !res.data) {
      setWError(res.error ?? 'Walk-in registration failed.');
    } else {
      setBanner({
        type: 'success',
        message: `Registered walk-in patient ${res.data.full_legal_name} (${res.data.patient_code}).`,
      });
      setWalkinOpen(false);
      setWName('');
      setWDob('');
      setWMobile('');
      setWEmail('');
      setWGender('');
      setWBlood('');
      setSelected(res.data);
      setAppts([]);
      await runSearch(res.data.patient_code);
    }
    setWBusy(false);
  };

  const openAssistedBooking = async () => {
    setBookOpen(true);
    setBookSlot(null);
    const res = await fetchPublicDoctors();
    if (res.ok && res.data) {
      setDoctors(res.data);
      if (res.data.length > 0 && !bookDocId) {
        setBookDocId(res.data[0]!.id);
        setBookDuration(res.data[0]!.offered_durations_minutes[0] ?? 30);
      }
    }
  };

  useEffect(() => {
    if (!bookOpen || !bookDocId || !bookDate) return;
    let active = true;
    const loadSlots = async () => {
      const res = await fetchAvailableSlots({
        doctorId: bookDocId,
        fromDate: bookDate,
        toDate: bookDate,
        durationMinutes: bookDuration,
      });
      if (!active) return;
      setBookSlots(res.ok && res.data ? res.data : []);
      setBookSlot(null);
    };
    void loadSlots();
    return () => {
      active = false;
    };
  }, [bookOpen, bookDocId, bookDate, bookDuration]);

  const handleConfirmAssistedBook = async () => {
    if (!selected || !bookDocId || !bookSlot) return;
    setBookBusy(true);
    setBanner(null);
    const res = await bookAppointment({
      doctorId: bookDocId,
      slotStart: bookSlot.slot_start,
      durationMinutes: bookDuration,
      patientId: selected.id,
      reason: 'Staff-assisted booking',
    });
    if (!res.ok || !res.data) {
      setBanner({ type: 'error', message: res.error ?? 'Assisted booking failed.' });
    } else {
      setBanner({
        type: 'success',
        message: `Booked ${res.data.appointment_code} for ${selected.full_legal_name}.`,
      });
      setBookOpen(false);
      await loadPatientAppointments(selected.id);
    }
    setBookBusy(false);
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || !selected) return;
    setCancelBusy(true);
    const res = await cancelAppointment({
      appointmentId: cancelTarget.id,
      reason: 'Staff-assisted cancellation',
    });
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error ?? 'Cancellation failed.' });
    } else {
      setBanner({
        type: 'success',
        message: `Cancelled ${cancelTarget.appointment_code}.`,
      });
      setCancelTarget(null);
      await loadPatientAppointments(selected.id);
    }
    setCancelBusy(false);
  };

  const activeDoctorObj = doctors.find((d) => d.id === bookDocId) ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">{portalLabel}</Badge>}
        title="Patient Lookup & Walk-In Registration"
        description="Minimum-necessary patient lookup with audit logging, walk-in registration (mobile required, email optional), and assisted appointment scheduling."
        actions={
          <Button type="button" onClick={() => setWalkinOpen(true)}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Register walk-in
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

      <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 sm:flex-row">
        <div className="flex-1">
          <Label htmlFor="patientLookupInput" className="sr-only">
            Search patients by ID, name, mobile, or email
          </Label>
          <Input
            id="patientLookupInput"
            placeholder="Search by Patient ID (MF-...), legal name, mobile, or email"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Button type="submit" variant="outline">
          <Search className="h-4 w-4" aria-hidden="true" />
          Search
        </Button>
      </form>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-3 lg:col-span-2">
          {loadingList ? (
            <Skeleton className="h-64 w-full rounded-xl" />
          ) : patients.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="No matching patients"
              description="Try another identifier or register a walk-in patient."
            />
          ) : (
            <ul className="space-y-2">
              {patients.map((p) => {
                const isSelected = selected?.id === p.id;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleSelectPatient(p)}
                      className={`w-full rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        isSelected
                          ? 'border-primary bg-secondary/50'
                          : 'border-border bg-card hover:border-primary/50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-primary">
                          {p.patient_code}
                        </span>
                        {!p.email ? (
                          <Badge variant="warning" className="text-[10px]">
                            No email
                          </Badge>
                        ) : null}
                        {!p.is_active ? (
                          <Badge variant="destructive" className="text-[10px]">
                            Inactive
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm font-semibold text-foreground">
                        {p.full_legal_name}
                      </p>
                      <p className="text-xs text-muted-foreground">{p.mobile_number}</p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="lg:col-span-3">
          {!selected ? (
            <EmptyState
              icon={<Search className="h-6 w-6" />}
              title="Select a patient"
              description="View minimum-necessary patient details, appointment history, and assist with scheduling."
            />
          ) : (
            <Card>
              <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="mint" className="font-mono">
                      {selected.patient_code}
                    </Badge>
                    {!selected.email ? <Badge variant="warning">Walk-in (no email)</Badge> : null}
                  </div>
                  <CardTitle className="mt-2 text-lg">{selected.full_legal_name}</CardTitle>
                  <CardDescription>
                    DOB: {selected.date_of_birth} · Mobile: {selected.mobile_number}
                    {selected.email ? ` · Email: ${selected.email}` : ' · Email reminders disabled'}
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  disabled={!selected.is_active}
                  onClick={() => void openAssistedBooking()}
                >
                  <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                  Assist booking
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Appointments ({appts.length})
                </p>
                {loadingAppts ? (
                  <Skeleton className="h-32 w-full rounded-xl" />
                ) : appts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No appointments recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {appts.map((a) => (
                      <li
                        key={a.id}
                        className="flex flex-col justify-between gap-2 py-3 text-sm sm:flex-row sm:items-center"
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
                            {a.doctor_name} · {a.department_name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatSlotDateTime(a.slot_start)} IST ({a.duration_minutes}m)
                          </p>
                        </div>
                        {a.status === 'confirmed' || a.status === 'checked_in' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-[#f3c6c2] text-[#9b1c1c]"
                            onClick={() => setCancelTarget(a)}
                          >
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                            Cancel
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Walk-In Registration Dialog */}
      <Dialog open={walkinOpen} onOpenChange={(o) => !o && setWalkinOpen(false)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Register Walk-In Patient</DialogTitle>
            <DialogDescription>
              Mobile number is required. Email is optional for walk-in patients (no online login is
              created). Patient ID is assigned securely by the database.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleWalkinSubmit(e)} className="space-y-3">
            {wError ? (
              <p role="alert" className="rounded-lg bg-[#fef1f0] px-3 py-2 text-xs text-[#9b1c1c]">
                {wError}
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="wName">Full legal name *</Label>
                <Input
                  id="wName"
                  required
                  value={wName}
                  onChange={(e) => setWName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wDob">Date of birth *</Label>
                <Input
                  id="wDob"
                  type="date"
                  required
                  value={wDob}
                  onChange={(e) => setWDob(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wMobile">Mobile number *</Label>
                <Input
                  id="wMobile"
                  required
                  placeholder="+91 98765 43210"
                  value={wMobile}
                  onChange={(e) => setWMobile(e.target.value)}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="wEmail">Email (optional)</Label>
                <Input
                  id="wEmail"
                  type="email"
                  placeholder="Leave blank for patients without email"
                  value={wEmail}
                  onChange={(e) => setWEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wGender">Gender (optional)</Label>
                <Input id="wGender" value={wGender} onChange={(e) => setWGender(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wBlood">Blood group (optional)</Label>
                <Input
                  id="wBlood"
                  placeholder="e.g. O+"
                  value={wBlood}
                  onChange={(e) => setWBlood(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setWalkinOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={wBusy}>
                {wBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Registering…
                  </>
                ) : (
                  'Register patient'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Assisted Booking Dialog */}
      <Dialog open={bookOpen} onOpenChange={(o) => !o && setBookOpen(false)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Assist Appointment Booking</DialogTitle>
            <DialogDescription>
              Booking for {selected?.full_legal_name} ({selected?.patient_code}).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="assistDoctor">Doctor</Label>
              <select
                id="assistDoctor"
                value={bookDocId}
                onChange={(e) => {
                  const id = e.target.value;
                  setBookDocId(id);
                  const d = doctors.find((x) => x.id === id);
                  if (d) setBookDuration(d.offered_durations_minutes[0] ?? 30);
                }}
                className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name} — {d.specialty}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="assistDate">Date</Label>
                <Input
                  id="assistDate"
                  type="date"
                  min={defaultDatePlusDays(0)}
                  max={defaultDatePlusDays(30)}
                  value={bookDate}
                  onChange={(e) => setBookDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="assistDur">Duration</Label>
                <select
                  id="assistDur"
                  value={String(bookDuration)}
                  onChange={(e) => setBookDuration(Number(e.target.value))}
                  className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                >
                  {(activeDoctorObj?.offered_durations_minutes ?? [30]).map((m) => (
                    <option key={m} value={String(m)}>
                      {m} minutes
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {bookSlots.length === 0 ? (
                <p className="text-sm text-muted-foreground">No available slots on this date.</p>
              ) : (
                bookSlots.map((s) => (
                  <Button
                    key={s.slot_start}
                    size="sm"
                    variant={bookSlot?.slot_start === s.slot_start ? 'default' : 'outline'}
                    onClick={() => setBookSlot(s)}
                  >
                    {formatSlotTime(s.slot_start)}
                  </Button>
                ))
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBookOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!bookSlot || bookBusy}
              onClick={() => void handleConfirmAssistedBook()}
            >
              {bookBusy ? 'Booking…' : 'Confirm booking'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cancel Appointment Confirmation Dialog */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel appointment {cancelTarget?.appointment_code}?</DialogTitle>
            <DialogDescription>
              This cancels the appointment immediately, suppresses pending reminders, and notifies
              relevant parties with email addresses.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelTarget(null)}>
              Keep appointment
            </Button>
            <Button
              disabled={cancelBusy}
              className="bg-[#9b1c1c] text-white hover:bg-[#7f1616]"
              onClick={() => void handleConfirmCancel()}
            >
              Confirm cancellation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
