import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BellRing,
  CalendarCheck2,
  FileLock2,
  Headphones,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import heroDoctor from '@/assets/hero-doctor.webp';
import { ScrollReveal } from '@/components/motion/scroll-reveal';
import { StaggerContainer } from '@/components/motion/stagger-container';
import { AnimatedCounter } from '@/components/motion/animated-counter';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { fetchPublicDoctors, type PublicDoctor } from '@/features/appointments/appointments-api';
import {
  fetchActiveDepartments,
  type PublicDepartment,
} from '@/features/doctors/doctor-onboarding-api';

const SERVICE_QUARTET = [
  {
    title: 'Patient Portal',
    subtitle: 'Instant booking & records',
    to: '/patient',
    bg: 'bg-[#F7E372]',
    icon: UserRound,
    art: (
      <svg viewBox="0 0 120 96" fill="none" className="h-24 w-28 text-[#232A60]/25">
        <rect
          x="28"
          y="14"
          width="64"
          height="72"
          rx="14"
          stroke="currentColor"
          strokeWidth="3.5"
        />
        <circle cx="60" cy="40" r="11" stroke="currentColor" strokeWidth="3.5" />
        <path
          d="M41 69c4-11 34-11 38 0"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    title: 'Doctor Portal',
    subtitle: 'Schedules & consultations',
    to: '/doctor',
    bg: 'bg-[#B5E2C3]',
    icon: Stethoscope,
    art: (
      <svg viewBox="0 0 120 96" fill="none" className="h-24 w-28 text-[#232A60]/25">
        <path
          d="M38 18v24a20 20 0 0 0 40 0V18"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path
          d="M58 62v12a14 14 0 0 0 28 0v-6"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <circle cx="86" cy="60" r="8" stroke="currentColor" strokeWidth="3.5" />
      </svg>
    ),
  },
  {
    title: 'Help Desk',
    subtitle: 'Lookup, check-in & walk-ins',
    to: '/helpdesk',
    bg: 'bg-[#F4C8DB]',
    icon: Headphones,
    art: (
      <svg viewBox="0 0 120 96" fill="none" className="h-24 w-28 text-[#232A60]/25">
        <path
          d="M28 52a32 32 0 1 1 64 0"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <rect x="22" y="48" width="16" height="24" rx="7" stroke="currentColor" strokeWidth="3.5" />
        <rect x="82" y="48" width="16" height="24" rx="7" stroke="currentColor" strokeWidth="3.5" />
        <path
          d="M88 72c0 8-10 12-22 12"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    title: 'Admin Console',
    subtitle: 'Governance & audit oversight',
    to: '/admin',
    bg: 'bg-[#B8D4F8]',
    icon: ShieldCheck,
    art: (
      <svg viewBox="0 0 120 96" fill="none" className="h-24 w-28 text-[#232A60]/25">
        <path
          d="M60 12l32 12v24c0 19-13 31-32 38-19-7-32-19-32-38V24l32-12Z"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinejoin="round"
        />
        <path
          d="M46 48l10 10 18-18"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
] as const;

const DARK_BAND_CARDS = [
  {
    badge: 'Concurrency-Safe',
    title: 'Instant Auto-Confirmed Bookings',
    description:
      'PostgreSQL exclusion constraints guarantee zero double-bookings across doctors, buffers, and patient schedules.',
    metric: '10m',
    metricLabel: 'Default buffer',
    bg: 'bg-[#FCE8EE]',
    badgeClass: 'bg-[#F4C8DB] text-[#14193D]',
  },
  {
    badge: 'Zero-Trust Storage',
    title: 'Private Medical Documents',
    description:
      'PDF, JPG, and PNG records validated via magic bytes and served strictly through 60-second audited signed URLs.',
    metric: '60s',
    metricLabel: 'Signed link TTL',
    bg: 'bg-[#EBF3FE]',
    badgeClass: 'bg-[#B8D4F8] text-[#14193D]',
  },
  {
    badge: 'Reliable Outbox',
    title: 'Transactional Email Reminders',
    description:
      'Confirmations, 24-hour reminders, reschedules, and cancellation notices run safely out-of-band with Svix webhooks.',
    metric: '24h',
    metricLabel: 'Reminder window',
    bg: 'bg-[#FDF5C5]',
    badgeClass: 'bg-[#F7E372] text-[#14193D]',
  },
] as const;

export function PublicHomePage() {
  const [departments, setDepartments] = useState<PublicDepartment[]>([]);
  const [doctors, setDoctors] = useState<PublicDoctor[]>([]);
  const [selectedDept, setSelectedDept] = useState<string>('all');

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [deptRes, docRes] = await Promise.all([fetchActiveDepartments(), fetchPublicDoctors()]);
      if (!active) return;
      if (deptRes.ok && deptRes.data) setDepartments(deptRes.data);
      if (docRes.ok && docRes.data) setDoctors(docRes.data);
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const deptNameById = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments],
  );

  const visibleDoctors = useMemo(() => {
    if (selectedDept === 'all') return doctors;
    return doctors.filter((d) => d.department_id === selectedDept);
  }, [doctors, selectedDept]);

  return (
    <div className="bg-white">
      {/* Blush Halo Hero Frame + Deep Royal Navy Hero Card (matching reference video 00:02–00:05) */}
      <section className="bg-[#FBEAF2] px-4 pb-10 pt-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl space-y-5">
          <div className="mf-hero-gradient relative overflow-hidden rounded-[28px] px-6 pt-8 text-white shadow-[0_24px_60px_-24px_rgba(8,11,36,0.45)] sm:px-10 sm:pt-12 lg:px-14">
            {/* Subtle background grid & ambient blush glow */}
            <div
              aria-hidden="true"
              className="mf-grid-pattern pointer-events-none absolute inset-0 opacity-45"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-[#F4C8DB]/22 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="mf-float pointer-events-none absolute -left-16 bottom-0 h-56 w-56 rounded-full bg-[#B8D4F8]/18 blur-3xl"
            />

            {/* Giant background display word */}
            <div className="relative z-10 text-center">
              <h1 className="mf-hero-word select-none font-[var(--font-display)] text-[3.4rem] font-extrabold leading-none tracking-[-0.04em] text-[#E6E9FA] sm:text-[6.2rem] lg:text-[8.4rem]">
                Healthcare
              </h1>
            </div>

            {/* Doctor Portrait + Floating badges + Bottom CTA row */}
            <div className="relative z-20 -mt-6 grid items-end gap-6 sm:-mt-12 lg:-mt-16 lg:grid-cols-[1fr_auto_1fr]">
              {/* Left callout */}
              <ScrollReveal direction="left" delayMs={180} className="order-2 pb-8 lg:order-1">
                <div className="space-y-4 text-left">
                  <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm">
                    <span className="mf-live-dot inline-block h-2 w-2 rounded-full bg-[#F4C8DB]" />
                    Auto-confirmed appointments
                  </div>
                  <p className="max-w-xs text-xs font-medium uppercase leading-relaxed tracking-wider text-white/75">
                    Connected hospital care for patients, doctors, help desk, and administration —
                    powered by MediFlow.
                  </p>
                </div>
              </ScrollReveal>

              {/* Center portrait cutout cleanly layered in front of "Healthcare" */}
              <div className="order-1 mx-auto flex justify-center lg:order-2">
                <img
                  src={heroDoctor}
                  alt="Smiling MediFlow doctor ready for consultation"
                  className="h-[260px] w-auto select-none object-contain object-bottom drop-shadow-[0_18px_36px_rgba(8,11,36,0.38)] sm:h-[320px] lg:h-[370px]"
                />
              </div>

              {/* Right CTA — signature Blush Pink pill with dark navy arrow circle */}
              <ScrollReveal
                direction="right"
                delayMs={220}
                className="order-3 flex flex-col items-start gap-4 pb-8 lg:items-end"
              >
                <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm">
                  <FileLock2 className="h-3.5 w-3.5 text-[#F4C8DB]" aria-hidden="true" />
                  Private encrypted documents
                </div>
                <Button
                  asChild
                  variant="blush"
                  size="lg"
                  className="h-12 pl-2 pr-6 text-sm font-bold"
                >
                  <Link to="/patient/appointments">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#232A60] text-white transition-transform duration-200 group-hover:rotate-[-12deg] group-hover:scale-105">
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                    Book Consultation
                  </Link>
                </Button>
              </ScrollReveal>
            </div>
          </div>

          {/* 4-Column Pastel Portal Quartet (directly under hero, matching video 00:03–00:05) */}
          <StaggerContainer className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" staggerMs={80}>
            {SERVICE_QUARTET.map((tile) => (
              <Link
                key={tile.to}
                to={tile.to}
                className={`group mf-pastel-tile relative flex min-h-[215px] flex-col justify-between overflow-hidden rounded-[24px] p-5 ${tile.bg}`}
              >
                <div className="relative z-10 space-y-1">
                  <h2 className="text-xl font-extrabold leading-tight tracking-tight text-[#14193D]">
                    {tile.title}
                  </h2>
                  <p className="text-xs font-medium text-[#232A60]/75">{tile.subtitle}</p>
                </div>

                <div className="relative z-10 mt-6 flex items-end justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#232A60] text-white shadow-sm transition-transform duration-200 group-hover:rotate-45 group-hover:scale-105">
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="-mb-4 -mr-3 transition-transform duration-300 group-hover:-translate-y-1 group-hover:scale-105">
                    {tile.art}
                  </div>
                </div>
              </Link>
            ))}
          </StaggerContainer>
        </div>
      </section>

      {/* Interactive Filter Pills + Real Active Doctors Section (matching video 00:06–00:10) */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
        <ScrollReveal direction="up">
          <div className="space-y-2">
            <h2 className="text-3xl font-extrabold tracking-tight text-[#14193D] sm:text-4xl">
              Book an appointment for an
              <br className="hidden sm:block" /> in-clinic consultation
            </h2>
            <p className="text-sm text-muted-foreground">
              Live active doctors accepting bookings at MediFlow. Local development uses synthetic
              profiles only.
            </p>
          </div>
        </ScrollReveal>

        {/* Department filter pills */}
        <ScrollReveal direction="up" delayMs={80}>
          <div
            role="tablist"
            aria-label="Filter doctors by department"
            className="mt-6 flex flex-wrap gap-2.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedDept === 'all'}
              onClick={() => setSelectedDept('all')}
              className={`rounded-full border px-4 py-2 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                selectedDept === 'all'
                  ? 'border-[#232A60] bg-[#232A60] text-white shadow-sm'
                  : 'border-[#DFE3F0] bg-[#F3F5FB] text-[#14193D] hover:border-[#232A60]/50'
              }`}
            >
              All Departments
            </button>
            {departments.map((dept) => {
              const active = selectedDept === dept.id;
              return (
                <button
                  key={dept.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedDept(dept.id)}
                  className={`rounded-full border px-4 py-2 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                    active
                      ? 'border-[#232A60] bg-[#232A60] text-white shadow-sm'
                      : 'border-[#DFE3F0] bg-[#F3F5FB] text-[#14193D] hover:border-[#232A60]/50'
                  }`}
                >
                  {dept.name}
                </button>
              );
            })}
          </div>
        </ScrollReveal>

        {/* Active doctor cards */}
        <div key={selectedDept} className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {visibleDoctors.length === 0 ? (
            <div className="col-span-full rounded-[24px] border border-dashed border-[#CBD1E5] bg-[#F7F8FC] px-6 py-12 text-center">
              <p className="text-sm font-semibold text-[#14193D]">
                No active doctors in this department yet
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Select another department or sign in to submit a doctor onboarding application.
              </p>
              <Button asChild variant="outline" size="sm" className="mt-4">
                <Link to="/apply-doctor">Apply as Doctor</Link>
              </Button>
            </div>
          ) : (
            visibleDoctors.map((doc, idx) => (
              <Link
                key={doc.id}
                to="/patient/appointments"
                style={{ animationDelay: `${idx * 65}ms` }}
                className="group mf-filter-card-in mf-card-interactive flex flex-col overflow-hidden rounded-[24px] border border-[#DFE3F0] bg-white"
              >
                <div className="relative flex h-44 items-center justify-center bg-gradient-to-br from-[#F3F5FB] via-[#FBEAF2] to-[#EBF3FE]">
                  <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#232A60] text-2xl font-extrabold text-white shadow-md transition-transform duration-300 group-hover:scale-105">
                    {doc.full_name
                      .replace(/^Dr\.?\s+/i, '')
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0] ?? '')
                      .join('')
                      .toUpperCase()}
                  </div>
                  <Badge variant="default" className="absolute right-3.5 top-3.5 text-[10px]">
                    {deptNameById.get(doc.department_id) ?? doc.specialty}
                  </Badge>
                </div>
                <div className="flex flex-1 flex-col justify-between gap-3 p-5">
                  <div>
                    <h3 className="text-base font-bold text-[#14193D]">{doc.full_name}</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {doc.specialty} · {doc.qualifications}
                    </p>
                    <p className="mt-2 text-xs font-medium text-[#232A60]">
                      {doc.experience_years} yrs exp ·{' '}
                      {doc.offered_durations_minutes.map((m) => `${m}m`).join(' / ')} slots
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#232A60]">
                    Book slot
                    <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                  </span>
                </div>
              </Link>
            ))
          )}
        </div>
      </section>

      {/* High-Contrast Midnight Navy Showcase Band (matching video 00:11–00:16) */}
      <section className="mf-dark-band py-16 text-white sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <ScrollReveal direction="up">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                  Built for Safe, Reliable Care
                </h2>
                <p className="mt-2 max-w-xl text-sm text-white/70">
                  Security and scheduling correctness are enforced directly inside PostgreSQL,
                  private Storage, and verified Edge Functions.
                </p>
              </div>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="w-fit border-white/25 bg-white/10 text-white hover:border-[#F4C8DB] hover:bg-white/20 hover:text-white"
              >
                <Link to="/design-system">
                  Explore design system
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </ScrollReveal>

          <StaggerContainer className="mt-8 grid gap-5 md:grid-cols-3" staggerMs={85}>
            {DARK_BAND_CARDS.map((card) => (
              <div
                key={card.title}
                className={`mf-pastel-tile flex h-full flex-col justify-between rounded-[24px] p-6 text-[#14193D] ${card.bg}`}
              >
                <div className="space-y-4">
                  <span
                    className={`inline-block rounded-full px-3 py-1 text-[11px] font-bold ${card.badgeClass}`}
                  >
                    {card.badge}
                  </span>
                  <h3 className="text-xl font-extrabold leading-snug text-[#14193D]">
                    {card.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#232A60]/80">{card.description}</p>
                </div>
                <div className="mt-6 flex items-baseline gap-2 border-t border-[#14193D]/10 pt-4">
                  <span className="text-2xl font-extrabold text-[#14193D]">{card.metric}</span>
                  <span className="text-xs font-medium text-[#232A60]/70">{card.metricLabel}</span>
                </div>
              </div>
            ))}
          </StaggerContainer>
        </div>
      </section>

      {/* Playful Bento Highlights Section (matching video 00:19–00:22) */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-5 lg:grid-cols-2">
          <ScrollReveal direction="left">
            <div className="mf-pastel-tile flex h-full flex-col justify-between rounded-[28px] bg-[#F7E372] p-8 text-[#14193D]">
              <div className="space-y-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/75 px-3 py-1 text-xs font-bold text-[#14193D]">
                  <CalendarCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Hospital Scheduling
                </span>
                <h2 className="text-3xl font-extrabold leading-tight text-[#14193D]">
                  Zero overlaps, instant confirmations.
                </h2>
                <p className="max-w-md text-sm leading-relaxed text-[#14193D]/80">
                  Patients pick real-time slots offered by approved doctors, with automatic email
                  confirmations and 24-hour reminders.
                </p>
              </div>
              <Button asChild size="lg" className="mt-8 w-fit">
                <Link to="/auth/register">
                  Create Patient Account
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                </Link>
              </Button>
            </div>
          </ScrollReveal>

          <div className="grid gap-5">
            <ScrollReveal direction="right" delayMs={60}>
              <div className="mf-pastel-tile flex flex-col justify-between rounded-[28px] bg-[#232A60] p-7 text-white">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-[#F4C8DB]">
                      <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                      Join Our Clinical Team
                    </span>
                    <h3 className="text-2xl font-extrabold text-white">
                      Doctor Onboarding & Schedules
                    </h3>
                  </div>
                </div>
                <Button asChild variant="blush" size="sm" className="mt-6 w-fit">
                  <Link to="/apply-doctor">
                    Apply as Doctor
                    <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                  </Link>
                </Button>
              </div>
            </ScrollReveal>

            <div className="grid gap-5 sm:grid-cols-2">
              <ScrollReveal direction="up" delayMs={100}>
                <div className="mf-pastel-tile rounded-[24px] bg-[#B5E2C3] p-6 text-[#14193D]">
                  <p className="text-4xl font-extrabold">
                    <AnimatedCounter value={String(departments.length || 5)} />
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#14193D]/80">
                    Active Hospital Departments
                  </p>
                </div>
              </ScrollReveal>
              <ScrollReveal direction="up" delayMs={150}>
                <div className="mf-pastel-tile rounded-[24px] bg-[#F4C8DB] p-6 text-[#14193D]">
                  <p className="text-4xl font-extrabold">
                    <AnimatedCounter value={String(doctors.length)} />
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#14193D]/80">
                    Active Doctors Accepting Bookings
                  </p>
                </div>
              </ScrollReveal>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
