import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  RefreshCw,
  Stethoscope,
  UserPlus,
  XCircle,
} from 'lucide-react';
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
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  doctorReviewApprovalSchema,
  doctorReviewRejectionSchema,
  listDoctorApplications,
  provisionApprovedDoctor,
  reviewDoctorApplication,
  type DoctorApplicationDecision,
  type DoctorApplicationFilter,
  type DoctorApplicationRecord,
  type DoctorApplicationStatus,
  type DoctorProvisioningStatus,
} from '@/features/doctors/doctor-onboarding-api';
import {
  formatReviewTimestamp,
  formatShortRequestId,
} from '@/features/identity-review/identity-review-api';
import { cn } from '@/lib/utils';

const FILTERS: ReadonlyArray<{ value: DoctorApplicationFilter; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
];

function appStatusBadge(status: DoctorApplicationStatus) {
  switch (status) {
    case 'pending':
    case 'under_review':
      return (
        <Badge variant="warning">
          <Clock className="h-3 w-3" aria-hidden="true" />
          Pending
        </Badge>
      );
    case 'approved':
      return (
        <Badge variant="mint">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          Approved
        </Badge>
      );
    case 'rejected':
      return (
        <Badge variant="destructive">
          <XCircle className="h-3 w-3" aria-hidden="true" />
          Rejected
        </Badge>
      );
  }
}

function provisioningBadge(status: DoctorProvisioningStatus) {
  switch (status) {
    case 'not_started':
      return <Badge variant="muted">Not provisioned</Badge>;
    case 'in_progress':
      return <Badge variant="info">Provisioning…</Badge>;
    case 'provisioned':
      return <Badge variant="accent">Account provisioned</Badge>;
    case 'failed':
      return <Badge variant="destructive">Provisioning failed</Badge>;
  }
}

export function AdminDoctorApplicationsPage() {
  const [filter, setFilter] = useState<DoctorApplicationFilter>('pending');
  const [applications, setApplications] = useState<DoctorApplicationRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [selected, setSelected] = useState<DoctorApplicationRecord | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [notesError, setNotesError] = useState<string | null>(null);
  const [pendingDecision, setPendingDecision] = useState<DoctorApplicationDecision | null>(null);
  const [confirmProvision, setConfirmProvision] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadQueue = useCallback(async (targetFilter: DoctorApplicationFilter) => {
    setIsLoading(true);
    setLoadError(null);
    const result = await listDoctorApplications(targetFilter);
    if (!result.ok) {
      setLoadError(result.error ?? 'Unable to load doctor applications.');
      setApplications([]);
    } else {
      setApplications(result.data ?? []);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadQueue(filter);
  }, [filter, loadQueue]);

  const openApplication = (app: DoctorApplicationRecord) => {
    setSelected(app);
    setReviewNotes('');
    setNotesError(null);
    setPendingDecision(null);
    setConfirmProvision(false);
  };

  const closeDialog = () => {
    if (isSubmitting) return;
    setSelected(null);
    setReviewNotes('');
    setNotesError(null);
    setPendingDecision(null);
    setConfirmProvision(false);
  };

  const handlePrepareDecision = (decision: DoctorApplicationDecision) => {
    setNotesError(null);
    const schema =
      decision === 'rejected' ? doctorReviewRejectionSchema : doctorReviewApprovalSchema;
    const parsed = schema.safeParse(reviewNotes);
    if (!parsed.success) {
      setNotesError(parsed.error.issues[0]?.message ?? 'Please review your notes.');
      return;
    }
    setPendingDecision(decision);
  };

  const handleConfirmDecision = async () => {
    if (!selected || !pendingDecision) return;
    setIsSubmitting(true);
    setBanner(null);

    try {
      const result = await reviewDoctorApplication({
        applicationId: selected.id,
        decision: pendingDecision,
        reviewNotes,
      });

      if (!result.ok) {
        setNotesError(result.error ?? 'Review action failed.');
        setPendingDecision(null);
        await loadQueue(filter);
        return;
      }

      setBanner({
        type: 'success',
        message:
          pendingDecision === 'approved'
            ? `Approved ${selected.full_name}'s application. Account provisioning remains a separate trusted step and can be triggered from the Approved tab.`
            : `Rejected ${selected.full_name}'s application and queued a status notification email.`,
      });
      closeDialog();
      await loadQueue(filter);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmProvision = async () => {
    if (!selected) return;
    setIsSubmitting(true);
    setNotesError(null);
    setBanner(null);

    try {
      const result = await provisionApprovedDoctor(selected.id);
      if (!result.ok) {
        setNotesError(result.error ?? 'Provisioning failed.');
        setConfirmProvision(false);
        await loadQueue(filter);
        return;
      }

      setBanner({
        type: 'success',
        message: result.data?.idempotent_replay
          ? `Doctor account for ${selected.full_name} was already provisioned.`
          : `Doctor account provisioned for ${selected.full_name}${result.data?.doctor_code ? ` (${result.data.doctor_code})` : ''}.`,
      });
      closeDialog();
      await loadQueue(filter);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isPending = (status: DoctorApplicationStatus) =>
    status === 'pending' || status === 'under_review';

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">Admin Portal</Badge>}
        title="Doctor Onboarding Applications"
        description="Review prospective doctor applications and trigger trusted server-side account provisioning for approved doctors. Only active Administrators can access this queue."
        actions={
          <Button
            type="button"
            variant="outline"
            disabled={isLoading}
            onClick={() => void loadQueue(filter)}
          >
            <RefreshCw className={cn('h-4 w-4', isLoading && 'animate-spin')} aria-hidden="true" />
            Refresh queue
          </Button>
        }
      />

      {banner ? (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={
            banner.type === 'error'
              ? 'flex items-start gap-2.5 rounded-xl border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]'
              : 'flex items-start gap-2.5 rounded-xl border border-[#DFE3F0] bg-secondary px-4 py-3 text-sm text-primary'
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
        aria-label="Filter doctor applications by status"
        className="flex flex-wrap items-center gap-2"
      >
        {FILTERS.map((item) => {
          const active = filter === item.value;
          return (
            <Button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={active}
              variant={active ? 'default' : 'outline'}
              size="sm"
              onClick={() => setFilter(item.value)}
            >
              {item.label}
            </Button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading doctor applications">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : loadError ? (
        <Card className="border-[#f3c6c2] bg-[#fef1f0]/60">
          <CardContent className="flex items-start gap-3 p-5 text-sm text-[#9b1c1c]" role="alert">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <p>{loadError}</p>
          </CardContent>
        </Card>
      ) : applications.length === 0 ? (
        <EmptyState
          icon={<Stethoscope className="h-6 w-6" />}
          title={
            filter === 'pending'
              ? 'No pending doctor applications'
              : `No ${filter === 'all' ? '' : `${filter} `}doctor applications`
          }
          description="Applications submitted through the public doctor onboarding form will appear here for Admin review."
        />
      ) : (
        <div className="space-y-3">
          {applications.map((app) => (
            <Card
              key={app.id}
              className={cn('overflow-hidden', isPending(app.status) && 'border-[#f7d9b5]')}
            >
              <CardContent className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {appStatusBadge(app.status)}
                    {app.status === 'approved' ? provisioningBadge(app.provisioning_status) : null}
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {formatShortRequestId(app.id)}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      Submitted {formatReviewTimestamp(app.created_at)}
                    </span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-primary">
                      {app.full_name}{' '}
                      <span className="font-normal text-muted-foreground">
                        — {app.specialty}
                        {app.department_name ? ` (${app.department_name})` : ''}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {app.qualifications} · {app.experience_years} yrs exp · Reg:{' '}
                      <span className="font-mono">{app.license_number}</span>
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openApplication(app)}
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    {isPending(app.status) ? 'Review application' : 'View details'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Detail, Review & Provisioning Dialog */}
      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="max-w-xl">
          {selected ? (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 pb-1">
                  {appStatusBadge(selected.status)}
                  {selected.status === 'approved'
                    ? provisioningBadge(selected.provisioning_status)
                    : null}
                </div>
                <DialogTitle>
                  {confirmProvision
                    ? 'Confirm doctor account provisioning'
                    : pendingDecision
                      ? pendingDecision === 'approved'
                        ? 'Confirm application approval'
                        : 'Confirm application rejection'
                      : selected.full_name}
                </DialogTitle>
                <DialogDescription>
                  Application ID: <span className="font-mono text-xs">{selected.id}</span>
                </DialogDescription>
              </DialogHeader>

              {!pendingDecision && !confirmProvision ? (
                <div className="space-y-4 text-sm">
                  <dl className="grid gap-3 rounded-xl border border-border bg-background/70 p-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Email
                      </dt>
                      <dd className="break-words font-medium">{selected.applicant_email}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Mobile
                      </dt>
                      <dd className="font-medium">{selected.phone}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Department
                      </dt>
                      <dd className="font-medium">{selected.department_name ?? '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Specialization
                      </dt>
                      <dd className="font-medium">{selected.specialty}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Qualifications
                      </dt>
                      <dd className="font-medium">{selected.qualifications}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Medical registration #
                      </dt>
                      <dd className="font-mono font-semibold text-primary">
                        {selected.license_number}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Experience
                      </dt>
                      <dd className="font-medium">{selected.experience_years} years</dd>
                    </div>
                  </dl>

                  {selected.bio ? (
                    <div className="space-y-1">
                      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Professional summary
                      </p>
                      <p className="text-foreground">{selected.bio}</p>
                    </div>
                  ) : null}

                  {notesError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] px-3 py-2 text-xs text-[#9b1c1c]"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{notesError}</span>
                    </div>
                  ) : null}

                  {isPending(selected.status) ? (
                    <div className="space-y-1.5 border-t border-border pt-4">
                      <Label htmlFor="doctorReviewNotes">
                        Review notes (required to reject; optional to approve)
                      </Label>
                      <textarea
                        id="doctorReviewNotes"
                        rows={3}
                        value={reviewNotes}
                        onChange={(e) => {
                          setReviewNotes(e.target.value);
                          setNotesError(null);
                        }}
                        placeholder="Record internal verification note or reason for rejection."
                        className="flex w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1.5 rounded-lg border border-border bg-secondary/35 p-3 text-xs">
                      <p className="font-semibold text-primary">
                        Decision: {selected.status === 'approved' ? 'Approved' : 'Rejected'}
                      </p>
                      <p className="text-muted-foreground">
                        Reviewed by: {selected.reviewer_name ?? 'Administrator'}
                        {selected.reviewed_at
                          ? ` on ${formatReviewTimestamp(selected.reviewed_at)}`
                          : ''}
                      </p>
                      {selected.rejection_reason ? (
                        <p className="text-[#9b1c1c]">Reason: {selected.rejection_reason}</p>
                      ) : selected.review_notes ? (
                        <p className="text-foreground">Notes: {selected.review_notes}</p>
                      ) : null}
                      {selected.provisioning_error ? (
                        <p className="text-[#9b1c1c]">
                          Last provisioning error: {selected.provisioning_error}
                        </p>
                      ) : null}
                      {selected.provisioned_at ? (
                        <p className="text-primary">
                          Provisioned on {formatReviewTimestamp(selected.provisioned_at)}
                        </p>
                      ) : null}
                    </div>
                  )}

                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={closeDialog}>
                      Close
                    </Button>
                    {isPending(selected.status) ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          className="border-[#f3c6c2] text-[#9b1c1c] hover:bg-[#fef1f0]"
                          onClick={() => handlePrepareDecision('rejected')}
                        >
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          Reject
                        </Button>
                        <Button type="button" onClick={() => handlePrepareDecision('approved')}>
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Approve
                        </Button>
                      </>
                    ) : selected.status === 'approved' &&
                      (selected.provisioning_status === 'not_started' ||
                        selected.provisioning_status === 'failed') ? (
                      <Button type="button" onClick={() => setConfirmProvision(true)}>
                        <UserPlus className="h-4 w-4" aria-hidden="true" />
                        {selected.provisioning_status === 'failed'
                          ? 'Retry provisioning'
                          : 'Provision doctor account'}
                      </Button>
                    ) : null}
                  </DialogFooter>
                </div>
              ) : confirmProvision ? (
                <div className="space-y-4 text-sm">
                  <p className="leading-relaxed text-muted-foreground">
                    This invokes the trusted server-side provisioning function to invite{' '}
                    <span className="font-semibold text-foreground">
                      {selected.applicant_email}
                    </span>
                    , promote the account role to <span className="font-semibold">doctor</span>, and
                    create an active doctor record. Safe to retry if interrupted.
                  </p>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isSubmitting}
                      onClick={() => setConfirmProvision(false)}
                    >
                      Back
                    </Button>
                    <Button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleConfirmProvision()}
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Provisioning…
                        </>
                      ) : (
                        'Confirm & provision'
                      )}
                    </Button>
                  </DialogFooter>
                </div>
              ) : (
                <div className="space-y-4 text-sm">
                  <p className="leading-relaxed text-muted-foreground">
                    {pendingDecision === 'approved' ? (
                      <>
                        Approving marks <span className="font-semibold">{selected.full_name}</span>{' '}
                        as approved and queues a status email. Account provisioning remains a
                        separate, explicit step so failed provisioning never leaves partial active
                        records.
                      </>
                    ) : (
                      <>
                        Rejecting marks <span className="font-semibold">{selected.full_name}</span>{' '}
                        as rejected, records your reason, writes an audit entry, and queues a status
                        email.
                      </>
                    )}
                  </p>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isSubmitting}
                      onClick={() => setPendingDecision(null)}
                    >
                      Back
                    </Button>
                    <Button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleConfirmDecision()}
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Saving decision…
                        </>
                      ) : pendingDecision === 'approved' ? (
                        'Confirm approval'
                      ) : (
                        'Confirm rejection'
                      )}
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
