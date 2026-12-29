import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, Settings } from 'lucide-react';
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
  fetchHospitalSettingsAdmin,
  hospitalSettingsSchema,
  updateHospitalSettingsAdmin,
} from '@/features/admin/admin-api';

const DAYS = [
  { num: 0, label: 'Sun' },
  { num: 1, label: 'Mon' },
  { num: 2, label: 'Tue' },
  { num: 3, label: 'Wed' },
  { num: 4, label: 'Thu' },
  { num: 5, label: 'Fri' },
  { num: 6, label: 'Sat' },
] as const;

export function AdminSettingsPage() {
  const [hospitalName, setHospitalName] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [openDays, setOpenDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('18:00');
  const [minLead, setMinLead] = useState('60');
  const [maxHorizon, setMaxHorizon] = useState('30');
  const [slotGrid, setSlotGrid] = useState('15');
  const [bufferMin, setBufferMin] = useState('10');
  const [cutoffHrs, setCutoffHrs] = useState('6');
  const [maxResched, setMaxResched] = useState('2');
  const [maxDocMb, setMaxDocMb] = useState('10');
  const [postConsultDays, setPostConsultDays] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const load = useCallback(async (preserveBanner = false) => {
    setIsLoading(true);
    if (!preserveBanner) setBanner(null);
    const res = await fetchHospitalSettingsAdmin();
    if (!res.ok || !res.data) {
      setBanner({ type: 'error', message: res.error ?? 'Unable to load hospital settings.' });
    } else {
      const s = res.data;
      setHospitalName(s.hospital_name);
      setTimezone(s.timezone);
      setOpenDays(s.open_days_of_week);
      setStartTime(s.operating_start_time.slice(0, 5));
      setEndTime(s.operating_end_time.slice(0, 5));
      setMinLead(String(s.min_booking_lead_minutes));
      setMaxHorizon(String(s.max_booking_horizon_days));
      setSlotGrid(String(s.slot_grid_minutes));
      setBufferMin(String(s.default_buffer_minutes));
      setCutoffHrs(String(s.patient_change_cutoff_hours));
      setMaxResched(String(s.max_patient_reschedules));
      setMaxDocMb(String(Math.round(s.max_document_size_bytes / (1024 * 1024))));
      setPostConsultDays(
        s.doctor_post_consult_access_days !== null ? String(s.doctor_post_consult_access_days) : '',
      );
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleDay = (num: number) => {
    setOpenDays((prev) =>
      prev.includes(num) ? prev.filter((d) => d !== num) : [...prev, num].sort((a, b) => a - b),
    );
  };

  const buildPayload = () => ({
    hospitalName,
    openDaysOfWeek: openDays,
    operatingStartTime: startTime,
    operatingEndTime: endTime,
    minBookingLeadMinutes: Number(minLead),
    maxBookingHorizonDays: Number(maxHorizon),
    slotGridMinutes: Number(slotGrid) as 5 | 10 | 15 | 20 | 30 | 60,
    defaultBufferMinutes: Number(bufferMin),
    patientChangeCutoffHours: Number(cutoffHrs),
    maxPatientReschedules: Number(maxResched),
    maxDocumentSizeMb: Number(maxDocMb),
    doctorPostConsultAccessDays: postConsultDays.trim() === '' ? null : Number(postConsultDays),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    const parsed = hospitalSettingsSchema.safeParse(buildPayload());
    if (!parsed.success) {
      setBanner({ type: 'error', message: parsed.error.issues[0]?.message ?? 'Invalid values.' });
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSave = async () => {
    setSaving(true);
    setBanner(null);
    const res = await updateHospitalSettingsAdmin(buildPayload());
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error ?? 'Could not save settings.' });
    } else {
      setBanner({
        type: 'success',
        message: 'Hospital operational settings updated and recorded in the audit log.',
      });
      setConfirmOpen(false);
      await load(true);
    }
    setSaving(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">Admin Portal</Badge>}
        title="Hospital Settings"
        description="Manage database-backed scheduling, booking window, and document upload limits. Every change is validated server-side and audited."
        actions={
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Reload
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

      {isLoading ? (
        <Skeleton className="h-80 w-full rounded-xl" />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2 text-primary">
                <Settings className="h-5 w-5" aria-hidden="true" />
                <CardTitle className="text-lg">Hospital Identity & Operating Hours</CardTitle>
              </div>
              <CardDescription>
                Timezone is locked to <span className="font-mono">{timezone}</span> for scheduling
                consistency.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1 sm:col-span-3">
                  <Label htmlFor="hsName">Hospital name</Label>
                  <Input
                    id="hsName"
                    value={hospitalName}
                    onChange={(e) => setHospitalName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="hsStart">Opening time</Label>
                  <Input
                    id="hsStart"
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="hsEnd">Closing time</Label>
                  <Input
                    id="hsEnd"
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">Open days</p>
                <div className="flex flex-wrap gap-2">
                  {DAYS.map((d) => {
                    const active = openDays.includes(d.num);
                    return (
                      <Button
                        key={d.num}
                        type="button"
                        size="sm"
                        aria-pressed={active}
                        variant={active ? 'default' : 'outline'}
                        onClick={() => toggleDay(d.num)}
                      >
                        {d.label}
                      </Button>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Scheduling & Policy Defaults</CardTitle>
              <CardDescription>
                Changes apply to future slot generation and booking checks. Existing confirmed
                appointments retain their buffer snapshots.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="hsGrid">Slot grid (minutes)</Label>
                <select
                  id="hsGrid"
                  value={slotGrid}
                  onChange={(e) => setSlotGrid(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                >
                  {[5, 10, 15, 20, 30, 60].map((v) => (
                    <option key={v} value={String(v)}>
                      {v} minutes
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="hsBuffer">Default buffer (minutes)</Label>
                <Input
                  id="hsBuffer"
                  type="number"
                  min={0}
                  max={60}
                  value={bufferMin}
                  onChange={(e) => setBufferMin(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="hsLead">Min booking lead (minutes)</Label>
                <Input
                  id="hsLead"
                  type="number"
                  min={0}
                  max={1440}
                  value={minLead}
                  onChange={(e) => setMinLead(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="hsHorizon">Max booking horizon (days)</Label>
                <Input
                  id="hsHorizon"
                  type="number"
                  min={1}
                  max={90}
                  value={maxHorizon}
                  onChange={(e) => setMaxHorizon(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="hsCutoff">Patient change cutoff (hours)</Label>
                <Input
                  id="hsCutoff"
                  type="number"
                  min={0}
                  max={72}
                  value={cutoffHrs}
                  onChange={(e) => setCutoffHrs(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="hsResched">Max patient reschedules</Label>
                <Input
                  id="hsResched"
                  type="number"
                  min={0}
                  max={10}
                  value={maxResched}
                  onChange={(e) => setMaxResched(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="hsDocMb">Max document size (MB)</Label>
                <Input
                  id="hsDocMb"
                  type="number"
                  min={1}
                  max={50}
                  value={maxDocMb}
                  onChange={(e) => setMaxDocMb(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="hsPostDays">Doctor post-consult access (days, optional)</Label>
                <Input
                  id="hsPostDays"
                  type="number"
                  min={0}
                  placeholder="Pending policy"
                  value={postConsultDays}
                  onChange={(e) => setPostConsultDays(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>

          <div className="flex justify-end">
            <Button type="submit" disabled={saving}>
              Save settings
            </Button>
          </div>
        </form>
      )}

      <Dialog open={confirmOpen} onOpenChange={(o) => !o && setConfirmOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save hospital settings?</DialogTitle>
            <DialogDescription>
              Updated scheduling rules take effect immediately for new bookings and availability
              checks. This change is logged in the immutable audit log.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void handleConfirmSave()}>
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                'Confirm changes'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
