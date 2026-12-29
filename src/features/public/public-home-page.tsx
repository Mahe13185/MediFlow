import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarCheck2,
  Headphones,
  Lock,
  Palette,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import { PhaseNotice } from '@/components/shared/phase-notice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const PORTALS = [
  {
    title: 'Patient Portal',
    description:
      'Self-service profile, doctor availability, automatic appointment confirmation, history, and permitted document access.',
    to: '/patient',
    icon: UserRound,
    phase: 'UI Shell Ready',
  },
  {
    title: 'Doctor Portal',
    description:
      'Assigned appointments, schedule and leave workflows, and access scoped strictly to the doctor’s patients.',
    to: '/doctor',
    icon: Stethoscope,
    phase: 'UI Shell Ready',
  },
  {
    title: 'Help Desk Portal',
    description:
      'Patient lookup, assisted booking/rescheduling/cancellation, support ticket tracking, and templated outreach.',
    to: '/helpdesk',
    icon: Headphones,
    phase: 'UI Shell Ready',
  },
  {
    title: 'Admin Portal',
    description:
      'Doctor onboarding approvals, safe deactivation reassignment queues, staff management, and read-only audit logs.',
    to: '/admin',
    icon: ShieldCheck,
    phase: 'UI Shell Ready',
  },
];

const PRINCIPLES = [
  {
    icon: CalendarCheck2,
    title: 'Atomic booking reliability',
    body: 'Designed so normal appointments confirm automatically inside PostgreSQL transactions with database-level overlap protection (Phase 3/7).',
  },
  {
    icon: Lock,
    title: 'Server-enforced access control',
    body: 'UI routes never act as a security boundary. Data access will be enforced via Row Level Security, hardened RPCs, and private Storage signed URLs (Phases 4 & 11).',
  },
];

export function PublicHomePage() {
  return (
    <div>
      {/* Hero Section */}
      <section className="border-b border-border/70 bg-gradient-to-b from-secondary/65 via-card to-background">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="max-w-3xl space-y-6">
            <Badge variant="accent">Dedicated Hospital Platform • Phase 2 Foundation</Badge>
            <h1 className="text-4xl font-bold leading-[1.1] tracking-tight text-primary sm:text-5xl">
              Healthcare, connected.
            </h1>
            <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
              MediFlow brings patients, doctors, help desk staff, and hospital administrators into
              one calm, dependable appointment and management experience — built for real clinical
              operations.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button asChild size="lg">
                <Link to="/design-system">
                  <Palette className="h-4 w-4" />
                  Explore Design System
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link to="/patient">
                  Preview Portals
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>

          <PhaseNotice
            className="mt-10 max-w-3xl"
            message="This build contains only the Phase 2 frontend architecture, design tokens, and routing shells. Authentication, database migrations, booking, email delivery, and document uploads are intentionally not yet implemented."
          />
        </div>
      </section>

      {/* Portal Shells */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col gap-2">
          <h2 className="text-2xl font-bold text-primary">Portal Foundations</h2>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Each role receives a lazy-loaded, responsive workspace sharing MediFlow’s accessible
            design primitives.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          {PORTALS.map((portal) => {
            const Icon = portal.icon;
            return (
              <Card
                key={portal.to}
                className="group transition-shadow duration-150 hover:shadow-[var(--shadow-card)]"
              >
                <CardHeader>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-primary">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <Badge variant="mint">{portal.phase}</Badge>
                  </div>
                  <CardTitle>{portal.title}</CardTitle>
                  <CardDescription>{portal.description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Button asChild variant="ghost" size="sm" className="-ml-3">
                    <Link to={portal.to}>
                      Open shell
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Engineering Pillars */}
      <section className="border-t border-border/70 bg-card">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-14 sm:px-6 md:grid-cols-2 lg:px-8">
          {PRINCIPLES.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="flex gap-4 rounded-xl bg-background/80 p-6">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold text-primary">{item.title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{item.body}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
