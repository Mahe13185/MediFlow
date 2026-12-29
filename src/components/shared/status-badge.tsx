import { Badge, type BadgeProps } from '@/components/ui/badge';

export type AppointmentStatusKey =
  | 'confirmed'
  | 'checked_in'
  | 'in_consultation'
  | 'completed'
  | 'cancelled'
  | 'rescheduled'
  | 'no_show';

const STATUS_META: Record<
  AppointmentStatusKey,
  { label: string; variant: BadgeProps['variant']; dotClass: string }
> = {
  confirmed: { label: 'Confirmed', variant: 'mint', dotClass: 'bg-[#257a47]' },
  checked_in: { label: 'Checked in', variant: 'sky', dotClass: 'bg-[#1A3D6E]' },
  in_consultation: { label: 'In consultation', variant: 'accent', dotClass: 'bg-[#232A60]' },
  completed: { label: 'Completed', variant: 'muted', dotClass: 'bg-[#565C80]' },
  cancelled: { label: 'Cancelled', variant: 'destructive', dotClass: 'bg-[#b42318]' },
  rescheduled: { label: 'Rescheduled', variant: 'warning', dotClass: 'bg-[#b54708]' },
  no_show: { label: 'No-show', variant: 'muted', dotClass: 'bg-[#565C80]' },
};

interface StatusBadgeProps {
  status: AppointmentStatusKey;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const meta = STATUS_META[status];
  return (
    <Badge variant={meta.variant} className={className}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      {meta.label}
    </Badge>
  );
}
