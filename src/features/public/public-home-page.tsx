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
import { FloatingBackground } from '@/components/motion/floating-background';
import { ScrollReveal } from '@/components/motion/scroll-reveal';
import { StaggerContainer } from '@/components/motion/stagger-container';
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
      <section className="mf-hero-gradient relative overflow-hidden border-b border-border/50 text-white">
        <FloatingBackground variant="hero" />
        <div className="relative z-10 mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <ScrollReveal direction="up">
            <div className="max-w-3xl space-y-6">
              <Badge className="border-[#58e6d0]/40 bg-white/12 text-[#e5f8f3] backdrop-blur-sm">
                <span className="mf-live-dot inline-block h-2 w-2 rounded-full bg-[#58e6d0]" />
                Dedicated Hospital Management Platform
              </Badge>
              <h1 className="text-4xl font-bold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-6xl">
                Healthcare,{' '}
                <span className="bg-gradient-to-r from-[#58e6d0] via-[#19c6b0] to-[#e5f8f3] bg-clip-text text-transparent">
                  connected.
                </span>
              </h1>
              <p className="text-base leading-relaxed text-white/85 sm:text-lg">
                MediFlow brings patients, doctors, help desk staff, and hospital administrators into
                one calm, dependable appointment and management experience — built for real clinical
                operations.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button
                  asChild
                  size="lg"
                  className="bg-white from-white to-white text-[#073b3a] shadow-[0_10px_28px_-8px_rgba(0,0,0,0.35)] hover:bg-[#e5f8f3] hover:from-[#e5f8f3] hover:to-[#e5f8f3]"
                >
                  <Link to="/design-system">
                    <Palette className="h-4 w-4" />
                    Explore Design System
                  </Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  size="lg"
                  className="border-white/30 bg-white/10 text-white backdrop-blur-sm hover:border-[#58e6d0] hover:bg-white/20 hover:text-white"
                >
                  <Link to="/patient">
                    Preview Portals
                    <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                  </Link>
                </Button>
              </div>
            </div>
          </ScrollReveal>

          <ScrollReveal direction="up" delayMs={120}>
            <PhaseNotice
              className="mt-10 max-w-3xl border-[#58e6d0]/30 bg-white/10 text-white backdrop-blur-md [&_p]:text-white/90 [&_svg]:text-[#58e6d0]"
              title="Development environment notice"
              message="This application is running in a local development environment with synthetic data only. It has not been deployed to production or approved for live patient records."
            />
          </ScrollReveal>
        </div>
      </section>

      {/* Portal Shells */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
        <ScrollReveal direction="up">
          <div className="mb-8 flex flex-col gap-2">
            <h2 className="text-2xl font-bold text-primary sm:text-3xl">Portal Workspaces</h2>
            <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
              Each role receives a lazy-loaded, responsive workspace sharing MediFlow’s accessible
              design primitives.
            </p>
          </div>
        </ScrollReveal>

        <StaggerContainer className="grid gap-5 sm:grid-cols-2" staggerMs={85}>
          {PORTALS.map((portal) => {
            const Icon = portal.icon;
            return (
              <Card key={portal.to} className="group mf-card-interactive h-full border-[#cfe5df]">
                <CardHeader>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#e5f8f3] to-[#ccf2e8] text-[#087e75] transition-transform duration-200 group-hover:scale-105 group-hover:text-[#073b3a]">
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
                      Open portal
                      <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </StaggerContainer>
      </section>

      {/* Engineering Pillars */}
      <section className="border-t border-border/70 bg-card/80">
        <StaggerContainer
          className="mx-auto grid max-w-6xl gap-6 px-4 py-14 sm:px-6 md:grid-cols-2 lg:px-8"
          staggerMs={80}
        >
          {PRINCIPLES.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="group mf-card-interactive flex h-full gap-4 rounded-2xl border border-[#d4e3df] bg-background/80 p-6"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-[#087e75] transition-transform duration-200 group-hover:scale-105">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold text-primary">{item.title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{item.body}</p>
                </div>
              </div>
            );
          })}
        </StaggerContainer>
      </section>
    </div>
  );
}
