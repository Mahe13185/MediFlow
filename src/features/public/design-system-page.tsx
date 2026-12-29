import { CalendarClock, Inbox, Sparkles } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { PhaseNotice } from '@/components/shared/phase-notice';
import { StatCard } from '@/components/shared/stat-card';
import { StatusBadge, type AppointmentStatusKey } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { MEDIFLOW_COLORS } from '@/lib/design-tokens';

const SAMPLE_STATUSES: AppointmentStatusKey[] = [
  'confirmed',
  'checked_in',
  'in_consultation',
  'completed',
  'rescheduled',
  'cancelled',
  'no_show',
];

export function DesignSystemPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader
        badge={<Badge variant="accent">Living Reference • v0.1</Badge>}
        title="MediFlow Design System"
        description="Core color tokens, typography scale, accessible UI primitives, and healthcare status patterns shared across every MediFlow portal."
      />

      <PhaseNotice
        title="Synthetic visual preview"
        message="Sample labels, counts, and form controls below demonstrate styling and keyboard accessibility only — no data is submitted or stored."
      />

      {/* Brand Palette */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold text-primary">Color Palette</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MEDIFLOW_COLORS.map((color) => (
            <Card key={color.hex} className="overflow-hidden">
              <div
                className="flex h-24 items-end justify-between border-b border-border/60 p-4"
                style={{ backgroundColor: color.hex }}
              >
                <span
                  className={`tabular-nums rounded-md px-2 py-0.5 text-xs font-semibold ${
                    color.darkText ? 'bg-white/80 text-[#14193D]' : 'bg-black/25 text-white'
                  }`}
                >
                  {color.hex}
                </span>
              </div>
              <CardContent className="space-y-1.5 p-4">
                <p className="font-semibold text-primary">{color.name}</p>
                <p className="text-xs text-muted-foreground">{color.usage}</p>
                <p className="text-xs font-medium text-foreground/80">{color.contrastNote}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <Separator />

      {/* Buttons & Badges */}
      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Buttons</CardTitle>
            <CardDescription>Keyboard focusable with high-contrast hover states.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Destructive</Button>
            <Button size="sm">Small</Button>
            <Button size="lg">Large</Button>
            <Button disabled>Disabled</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Appointment Status Badges</CardTitle>
            <CardDescription>
              Aligned with the canonical workflow states (optional Q10 states included for preview).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2.5">
            {SAMPLE_STATUSES.map((status) => (
              <StatusBadge key={status} status={status} />
            ))}
          </CardContent>
        </Card>
      </section>

      {/* Form Controls & Dialog */}
      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Form Inputs</CardTitle>
            <CardDescription>Clean clinical spacing with clear label associations.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sample-name">Full name (synthetic preview)</Label>
              <Input id="sample-name" placeholder="e.g., Aarav Mehta (synthetic)" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sample-code">Internal patient ID format (pending Q2)</Label>
              <Input
                id="sample-code"
                className="tabular-nums"
                placeholder="Format awaiting client confirmation"
                disabled
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Accessible Dialog</CardTitle>
            <CardDescription>
              Radix Dialog primitive with focus trapping and Escape key dismissal.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-3">
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline">
                  <Sparkles className="h-4 w-4" />
                  Open preview dialog
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Example confirmation modal</DialogTitle>
                  <DialogDescription>
                    In later phases, critical actions such as cancelling or rescheduling an
                    appointment will use this accessible confirmation dialog.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="secondary" type="button">
                      Looks good
                    </Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </CardContent>
        </Card>
      </section>

      {/* Data Display */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold text-primary">Metrics, Loading & Empty States</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Sample Metric"
            value="—"
            helper="Live counts connect in Phases 7–10"
            icon={<CalendarClock className="h-5 w-5" />}
          />
          <Card className="p-5">
            <p className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Loading Skeleton
            </p>
            <div className="space-y-2.5">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-48 max-w-full" />
            </div>
          </Card>
          <EmptyState
            className="py-6"
            icon={<Inbox className="h-5 w-5" />}
            title="No records yet"
            description="Empty states keep portals calm and instructive before real data arrives."
          />
        </div>
      </section>
    </div>
  );
}
