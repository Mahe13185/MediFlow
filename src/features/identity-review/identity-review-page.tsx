import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  RefreshCw,
  ShieldCheck,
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
  approvalCommentSchema,
  fetchIdentityChangeReviewQueue,
  formatReviewTimestamp,
  formatShortRequestId,
  rejectionCommentSchema,
  submitIdentityChangeDecision,
  type ReviewDecision,
  type ReviewStatusFilter,
  type StaffIdentityChangeRequest,
} from '@/features/identity-review/identity-review-api';
import {
  formatDateOfBirth,
  formatIdentityFieldLabel,
  type IdentityChangeStatus,
} from '@/features/patients/patient-types';
import { cn } from '@/lib/utils';

const FILTERS: ReadonlyArray<{ value: ReviewStatusFilter; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
];

function formatFieldValue(field: StaffIdentityChangeRequest['field_name'], value: string): string {
  return field === 'date_of_birth' ? formatDateOfBirth(value) : value;
}

function statusBadge(status: IdentityChangeStatus) {
  switch (status) {
    case 'pending':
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

interface IdentityReviewPageProps {
  portalLabel: string;
}

export function IdentityReviewPage({ portalLabel }: IdentityReviewPageProps) {
  const [filter, setFilter] = useState<ReviewStatusFilter>('pending');
  const [requests, setRequests] = useState<StaffIdentityChangeRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bannerFeedback, setBannerFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Selected request dialog state
  const [selected, setSelected] = useState<StaffIdentityChangeRequest | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [notesError, setNotesError] = useState<string | null>(null);
  const [pendingDecision, setPendingDecision] = useState<ReviewDecision | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadQueue = useCallback(async (targetFilter: ReviewStatusFilter) => {
    setIsLoading(true);
    setLoadError(null);
    const result = await fetchIdentityChangeReviewQueue(targetFilter);
    if (!result.ok) {
      setLoadError(result.error ?? 'Unable to load identity change requests.');
      setRequests([]);
    } else {
      setRequests(result.data ?? []);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadQueue(filter);
  }, [filter, loadQueue]);

  const openRequest = (req: StaffIdentityChangeRequest) => {
    setSelected(req);
    setReviewNotes('');
    setNotesError(null);
    setPendingDecision(null);
  };

  const closeDialog = () => {
    if (isSubmitting) return;
    setSelected(null);
    setReviewNotes('');
    setNotesError(null);
    setPendingDecision(null);
  };

  const handlePrepareDecision = (decision: ReviewDecision) => {
    setNotesError(null);
    const schema = decision === 'rejected' ? rejectionCommentSchema : approvalCommentSchema;
    const parsed = schema.safeParse(reviewNotes);
    if (!parsed.success) {
      setNotesError(parsed.error.issues[0]?.message ?? 'Please review your comment.');
      return;
    }
    setPendingDecision(decision);
  };

  const handleConfirmDecision = async () => {
    if (!selected || !pendingDecision) return;
    setIsSubmitting(true);
    setBannerFeedback(null);

    try {
      const result = await submitIdentityChangeDecision({
        requestId: selected.id,
        decision: pendingDecision,
        reviewNotes,
      });

      if (!result.ok) {
        setNotesError(result.error ?? 'Could not complete this review action.');
        setPendingDecision(null);
        // Refresh queue in case another reviewer already acted on this row
        await loadQueue(filter);
        return;
      }

      const label = formatIdentityFieldLabel(selected.field_name).toLowerCase();
      setBannerFeedback({
        type: 'success',
        message:
          pendingDecision === 'approved'
            ? `Approved ${label} change for ${selected.patient_code}. The verified identity has been updated and an email notification was queued.`
            : `Rejected ${label} change for ${selected.patient_code}. The existing verified identity was preserved and an email notification was queued.`,
      });

      closeDialog();
      await loadQueue(filter);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        badge={<Badge variant="mint">{portalLabel}</Badge>}
        title="Patient Identity Change Review"
        description="Verify and approve or reject patient requests to update their full legal name or date of birth. Unrelated medical records and documents are not shown here."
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

      {bannerFeedback ? (
        <div
          role={bannerFeedback.type === 'error' ? 'alert' : 'status'}
          className={
            bannerFeedback.type === 'error'
              ? 'flex items-start gap-2.5 rounded-xl border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]'
              : 'flex items-start gap-2.5 rounded-xl border border-[#DFE3F0] bg-secondary px-4 py-3 text-sm text-primary'
          }
        >
          {bannerFeedback.type === 'error' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{bannerFeedback.message}</span>
        </div>
      ) : null}

      {/* Filter pills */}
      <div
        role="tablist"
        aria-label="Filter identity change requests by status"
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
        <div className="space-y-3" aria-busy="true" aria-label="Loading identity change requests">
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
      ) : requests.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-6 w-6" />}
          title={
            filter === 'pending'
              ? 'No pending identity change requests'
              : `No ${filter === 'all' ? '' : `${filter} `}identity change requests`
          }
          description="Requests submitted by patients for legal name or date of birth corrections will appear here for authorized review."
        />
      ) : (
        <div className="space-y-3">
          {requests.map((req) => (
            <Card
              key={req.id}
              className={cn(
                'overflow-hidden transition-colors',
                req.status === 'pending' && 'border-[#f7d9b5] bg-card',
              )}
            >
              <CardContent className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {statusBadge(req.status)}
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {formatShortRequestId(req.id)}
                    </Badge>
                    <Badge variant="mint" className="font-mono text-[11px]">
                      {req.patient_code}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      Submitted {formatReviewTimestamp(req.created_at)}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-primary">
                      {req.patient_full_legal_name}{' '}
                      <span className="font-normal text-muted-foreground">
                        — {formatIdentityFieldLabel(req.field_name)}
                      </span>
                    </p>
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="text-muted-foreground">
                        {formatFieldValue(req.field_name, req.current_value)}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                      <span className="font-semibold text-primary">
                        {formatFieldValue(req.field_name, req.requested_value)}
                      </span>
                    </p>
                  </div>

                  <p className="line-clamp-2 text-xs text-muted-foreground">Reason: {req.reason}</p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openRequest(req)}
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    {req.status === 'pending' ? 'Review request' : 'View details'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Detail & Confirmation Dialog */}
      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="max-w-xl">
          {selected ? (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 pb-1">
                  {statusBadge(selected.status)}
                  <Badge variant="mint" className="font-mono text-[11px]">
                    {selected.patient_code}
                  </Badge>
                </div>
                <DialogTitle>
                  {pendingDecision
                    ? pendingDecision === 'approved'
                      ? 'Confirm identity change approval'
                      : 'Confirm identity change rejection'
                    : `${formatIdentityFieldLabel(selected.field_name)} change request`}
                </DialogTitle>
                <DialogDescription>
                  Request ID: <span className="font-mono text-xs">{selected.id}</span>
                </DialogDescription>
              </DialogHeader>

              {!pendingDecision ? (
                <div className="space-y-4 text-sm">
                  <div className="grid gap-3 rounded-xl border border-border bg-background/70 p-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Current verified value
                      </p>
                      <p className="font-semibold text-foreground">
                        {formatFieldValue(selected.field_name, selected.current_value)}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Requested new value (read-only)
                      </p>
                      <p className="font-semibold text-primary">
                        {formatFieldValue(selected.field_name, selected.requested_value)}
                      </p>
                    </div>
                  </div>

                  <dl className="space-y-2.5">
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Reason provided by patient
                      </dt>
                      <dd className="mt-0.5 text-foreground">{selected.reason}</dd>
                    </div>
                    {selected.supporting_info ? (
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                          Supporting information
                        </dt>
                        <dd className="mt-0.5 text-foreground">{selected.supporting_info}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Submitted at
                      </dt>
                      <dd className="mt-0.5 text-muted-foreground">
                        {formatReviewTimestamp(selected.created_at)}
                      </dd>
                    </div>
                  </dl>

                  {selected.status === 'pending' ? (
                    <div className="space-y-1.5 border-t border-border pt-4">
                      <Label htmlFor="reviewNotes">
                        Review comment (required to reject; optional to approve)
                      </Label>
                      <textarea
                        id="reviewNotes"
                        rows={3}
                        value={reviewNotes}
                        onChange={(e) => {
                          setReviewNotes(e.target.value);
                          setNotesError(null);
                        }}
                        placeholder="Record verification note or explain the rejection reason shown to the patient."
                        className="flex w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-invalid={Boolean(notesError)}
                      />
                      {notesError ? (
                        <p className="text-xs text-[#9b1c1c]" role="alert">
                          {notesError}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div className="space-y-1.5 rounded-lg border border-border bg-secondary/35 p-3 text-xs">
                      <p className="font-semibold text-primary">
                        Decision recorded:{' '}
                        {selected.status === 'approved' ? 'Approved' : 'Rejected'}
                      </p>
                      <p className="text-muted-foreground">
                        Reviewed by: {selected.reviewer_name ?? 'Authorized staff'}
                        {selected.reviewed_at
                          ? ` on ${formatReviewTimestamp(selected.reviewed_at)}`
                          : ''}
                      </p>
                      {selected.review_notes ? (
                        <p className="text-foreground">Comment: {selected.review_notes}</p>
                      ) : null}
                    </div>
                  )}

                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={closeDialog}>
                      Close
                    </Button>
                    {selected.status === 'pending' ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          className="border-[#f3c6c2] text-[#9b1c1c] hover:bg-[#fef1f0]"
                          onClick={() => handlePrepareDecision('rejected')}
                        >
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          Reject request
                        </Button>
                        <Button type="button" onClick={() => handlePrepareDecision('approved')}>
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Approve request
                        </Button>
                      </>
                    ) : null}
                  </DialogFooter>
                </div>
              ) : (
                <div className="space-y-4 text-sm">
                  <p className="leading-relaxed text-muted-foreground">
                    {pendingDecision === 'approved' ? (
                      <>
                        Approving will permanently update{' '}
                        <span className="font-semibold text-foreground">
                          {selected.patient_code}
                        </span>
                        &apos;s verified{' '}
                        <span className="font-semibold text-foreground">
                          {formatIdentityFieldLabel(selected.field_name).toLowerCase()}
                        </span>{' '}
                        to{' '}
                        <span className="font-semibold text-primary">
                          {formatFieldValue(selected.field_name, selected.requested_value)}
                        </span>
                        , preserve the Patient ID, write an audit record, and queue a patient email
                        notification.
                      </>
                    ) : (
                      <>
                        Rejecting will keep{' '}
                        <span className="font-semibold text-foreground">
                          {selected.patient_code}
                        </span>
                        &apos;s existing verified record unchanged, record your rejection comment
                        for the patient, write an audit record, and queue a patient email
                        notification.
                      </>
                    )}
                  </p>
                  {reviewNotes.trim().length > 0 ? (
                    <div className="rounded-lg border border-border bg-background/80 p-3 text-xs text-foreground">
                      Comment: {reviewNotes.trim()}
                    </div>
                  ) : null}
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
                          Recording decision…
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
