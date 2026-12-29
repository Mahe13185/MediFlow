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
  confirmed: { label: 'Confirmed', variant: 'accent', dotClass: 'bg-[#07c4a9]' },
  checked_in: { label: 'Checked in', variant: 'info', dotClass: 'bg-[#0e5a7b]' },
  in_consultation: { label: 'In consultation', variant: 'mint', dotClass: 'bg-[#005450]' },
  completed: { label: 'Completed', variant: 'muted', dotClass: 'bg-[#4c625d]' },
  cancelled: { label: 'Cancelled', variant: 'destructive', dotClass: 'bg-[#b42318]' },
  rescheduled: { label: 'Rescheduled', variant: 'warning', dotClass: 'bg-[#b54708]' },
  no_show: { label: 'No-show', variant: 'muted', dotClass: 'bg-[#6b7f7a]' },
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
