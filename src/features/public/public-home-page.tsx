import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BellRing,
  CalendarCheck2,
  CalendarClock,
  ChevronDown,
  Clock,
  FileLock2,
  Headphones,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import heroDoctor from '@/assets/hero-doctor.webp';
import { AnimatedCounter } from '@/components/motion/animated-counter';
import { MarqueeStrip } from '@/components/motion/marquee-strip';
import { ScrollReveal } from '@/components/motion/scroll-reveal';
import { SpotlightCard } from '@/components/motion/spotlight-card';
import { StaggerContainer } from '@/components/motion/stagger-container';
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
    spot: 'rgba(255, 255, 255, 0.45)',
    icon: UserRound,
    art: (
      <svg viewBox="0 0 120 96" fill="none" className="h-24 w-28 text-[#232A60]/22">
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
    spot: 'rgba(255, 255, 255, 0.45)',
    icon: Stethoscope,
    art: (
      <svg viewBox="0 0 120 96" fill="none" className="h-24 w-28 text-[#232A60]/22">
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
    spot: 'rgba(255, 255, 255, 0.42)',
    icon: Headphones,
    art: (
      <svg viewBox="0 0 120 96" fill="none" className="h-24 w-28 text-[#232A60]/22">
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
    spot: 'rgba(255, 255, 255, 0.45)',
    icon: ShieldCheck,
    art: (
      <svg viewBox="0 0 120 96" fill="none" className="h-24 w-28 text-[#232A60]/22">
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

const MARQUEE_ITEMS = [
  'Instant Auto-Confirmed Bookings',
  'Zero Double-Bookings',
  '24-Hour Smart Email Reminders',
  'Private Encrypted Records',
  'Mon–Sat · 9 AM to 6 PM IST',
  '15 / 30 / 60 Min Consultations',
  'Dedicated Hospital Platform',
] as const;

const JOURNEY_STEPS = [
  {
    step: '01',
    title: 'Choose your specialist',
    description:
      'Browse active hospital doctors by department, qualifications, experience, and offered consultation durations.',
    icon: Stethoscope,
    pillBg: 'bg-[#F7E372]',
  },
  {
    step: '02',
    title: 'Pick a live slot',
    description:
      'Availability is computed server-side honoring schedules, breaks, leave, holidays, and a 10-minute buffer between visits.',
    icon: CalendarClock,
    pillBg: 'bg-[#B5E2C3]',
  },
  {
    step: '03',
    title: 'Confirmed & reminded',
    description:
      'Your appointment confirms instantly with no manual waiting — plus an email confirmation and a 24-hour reminder.',
    icon: BellRing,
    pillBg: 'bg-[#F4C8DB]',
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
      'Confirmations, 24-hour reminders, reschedules, and cancellation notices run safely out-of-band with retry protection.',
    metric: '24h',
    metricLabel: 'Reminder window',
    bg: 'bg-[#FDF5C5]',
    badgeClass: 'bg-[#F7E372] text-[#14193D]',
  },
] as const;

const FAQS = [
  {
    q: 'Are appointments confirmed immediately after booking?',
    a: 'Yes. Once our database transaction locks the slot safely, your booking is automatically confirmed — no waiting for manual admin approval.',
  },
  {
    q: 'Can I reschedule or cancel my appointment online?',
    a: 'Patients can cancel or reschedule up to 6 hours before their visit (up to 2 patient-initiated reschedules per appointment chain). Within 6 hours, our Help Desk team assists directly.',
  },
  {
    q: 'How are my uploaded medical documents protected?',
    a: 'Documents live in a private storage bucket with zero public URLs. Only PDF, JPG, JPEG, and PNG files up to 10 MB are accepted after server-side magic-byte checks, and every download uses a short-lived audited signed URL.',
  },
  {
    q: 'What happens if my doctor goes on leave?',
    a: 'Existing confirmed appointments are never silently deleted or cancelled. Patients are notified immediately while Admin/Help Desk reviews alternatives and waits for your explicit acceptance before confirming any replacement.',
  },
] as const;

export function PublicHomePage() {
  const [departments, setDepartments] = useState<PublicDepartment[]>([]);
  const [doctors, setDoctors] = useState<PublicDoctor[]>([]);
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const heroWordRef = useRef<HTMLHeadingElement>(null);
  const heroPortraitRef = useRef<HTMLImageElement>(null);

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

  // Gentle scroll-linked parallax depth inside the hero card (GPU transform only)
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      return;
    }

    let rafId = 0;
    const updateParallax = () => {
      const y = Math.min(window.scrollY, 520);
      if (heroWordRef.current) {
        heroWordRef.current.style.transform = `translate3d(0, ${(y * 0.14).toFixed(1)}px, 0)`;
      }
      if (heroPortraitRef.current) {
        heroPortraitRef.current.style.transform = `translate3d(0, ${(y * 0.05).toFixed(1)}px, 0)`;
      }
    };

    const onScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateParallax);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(rafId);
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

  const doctorCountByDept = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of doctors) {
      counts.set(d.department_id, (counts.get(d.department_id) ?? 0) + 1);
    }
    return counts;
  }, [doctors]);

  return (
    <div className="bg-white">
      {/* Blush Halo Hero Frame + Deep Royal Navy Parallax Hero Card */}
      <section className="bg-[#FBEAF2] px-4 pb-10 pt-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl space-y-5">
          <div className="mf-hero-gradient relative overflow-hidden rounded-[28px] px-6 pt-8 text-white shadow-[0_24px_60px_-24px_rgba(8,11,36,0.45)] sm:px-10 sm:pt-12 lg:px-14">
            {/* Subtle background grid & breathing ambient glow orbs */}
            <div
              aria-hidden="true"
              className="mf-grid-pattern pointer-events-none absolute inset-0 opacity-45"
            />
            <div
              aria-hidden="true"
              className="mf-orb-breathe pointer-events-none absolute -right-16 -top-20 h-80 w-80 rounded-full bg-[#F4C8DB]/26 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="mf-float pointer-events-none absolute -left-16 bottom-0 h-60 w-60 rounded-full bg-[#B8D4F8]/22 blur-3xl"
            />

            {/* Giant display word with scroll-linked parallax */}
            <div className="relative z-10 text-center">
              <h1
                ref={heroWordRef}
                className="mf-hero-word select-none font-[var(--font-display)] text-[3.4rem] font-extrabold leading-none tracking-[-0.04em] text-[#E6E9FA] will-change-transform sm:text-[6.2rem] lg:text-[8.4rem]"
              >
                Healthcare
              </h1>
            </div>

            {/* Doctor portrait + floating status chips + shiny blush CTA */}
            <div className="relative z-20 -mt-6 grid items-end gap-6 sm:-mt-12 lg:-mt-16 lg:grid-cols-[1fr_auto_1fr]">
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
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-white/75">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-[#F4C8DB]" aria-hidden="true" />
                      Mon–Sat · 9 AM–6 PM IST
                    </span>
                  </div>
                </div>
              </ScrollReveal>

              {/* Center portrait cutout cleanly layered in front of "Healthcare" */}
              <div className="order-1 mx-auto flex justify-center lg:order-2">
                <img
                  ref={heroPortraitRef}
                  src={heroDoctor}
                  alt="Smiling MediFlow doctor ready for consultation"
                  className="h-[260px] w-auto select-none object-contain object-bottom drop-shadow-[0_18px_36px_rgba(8,11,36,0.38)] will-change-transform sm:h-[320px] lg:h-[370px]"
                />
              </div>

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
                  className="mf-btn-shine h-12 pl-2 pr-6 text-sm font-bold"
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

          {/* 4-Column Pastel Portal Quartet with cursor spotlight & 3D tilt */}
          <StaggerContainer className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" staggerMs={80}>
            {SERVICE_QUARTET.map((tile) => (
              <SpotlightCard
                key={tile.to}
                spotlightColor={tile.spot}
                className={`rounded-[24px] ${tile.bg}`}
              >
                <Link
                  to={tile.to}
                  className="group relative z-10 flex min-h-[215px] flex-col justify-between overflow-hidden rounded-[24px] p-5"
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
                    <div className="-mb-4 -mr-3 transition-transform duration-300 group-hover:-translate-y-1.5 group-hover:scale-105">
                      {tile.art}
                    </div>
                  </div>
                </Link>
              </SpotlightCard>
            ))}
          </StaggerContainer>
        </div>
      </section>

      {/* Infinite Smooth Marquee Ribbon */}
      <MarqueeStrip items={MARQUEE_ITEMS} />

      {/* Interactive Filter Pills + Real Active Doctors Directory */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
        <ScrollReveal direction="up">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBEAF2] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#232A60]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Live Availability
              </span>
              <h2 className="text-3xl font-extrabold tracking-tight text-[#14193D] sm:text-4xl">
                Book an appointment for an
                <br className="hidden sm:block" /> in-clinic consultation
              </h2>
              <p className="text-sm text-muted-foreground">
                Active doctors accepting bookings at MediFlow right now.
              </p>
            </div>
            <Button asChild variant="outline" size="sm" className="w-fit shrink-0">
              <Link to="/apply-doctor">
                Join as a doctor
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </ScrollReveal>

        {/* Department filter pills with live counts */}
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
              className={`cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold transition-all duration-200 ${
                selectedDept === 'all'
                  ? 'border-[#232A60] bg-[#232A60] text-white shadow-sm'
                  : 'border-[#DFE3F0] bg-[#F3F5FB] text-[#14193D] hover:border-[#232A60]/50'
              }`}
            >
              All Departments ({doctors.length})
            </button>
            {departments.map((dept) => {
              const active = selectedDept === dept.id;
              const count = doctorCountByDept.get(dept.id) ?? 0;
              return (
                <button
                  key={dept.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedDept(dept.id)}
                  className={`cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold transition-all duration-200 ${
                    active
                      ? 'border-[#232A60] bg-[#232A60] text-white shadow-sm'
                      : 'border-[#DFE3F0] bg-[#F3F5FB] text-[#14193D] hover:border-[#232A60]/50'
                  }`}
                >
                  {dept.name}
                  {count > 0 ? <span className="ml-1.5 opacity-75">{count}</span> : null}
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
                Select another department or submit a doctor onboarding application.
              </p>
              <Button asChild variant="outline" size="sm" className="mt-4">
                <Link to="/apply-doctor">Apply as Doctor</Link>
              </Button>
            </div>
          ) : (
            visibleDoctors.map((doc, idx) => (
              <SpotlightCard
                key={doc.id}
                spotlightColor="rgba(244, 200, 219, 0.28)"
                className="mf-filter-card-in rounded-[24px] border border-[#DFE3F0] bg-white shadow-[var(--shadow-soft)] hover:shadow-[var(--shadow-card)]"
              >
                <Link
                  to="/patient/appointments"
                  style={{ animationDelay: `${idx * 65}ms` }}
                  className="group relative z-10 flex h-full flex-col overflow-hidden rounded-[24px]"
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
                    <span className="absolute bottom-3 left-3.5 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-semibold text-[#144329] shadow-xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#257a47]" />
                      Accepting bookings
                    </span>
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
              </SpotlightCard>
            ))
          )}
        </div>
      </section>

      {/* Animated 3-Step Patient Journey */}
      <section className="bg-[#F7F8FC] py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <ScrollReveal direction="up">
            <div className="text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#232A60] shadow-xs">
                How It Works
              </span>
              <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-[#14193D] sm:text-4xl">
                Three calm steps to your visit
              </h2>
            </div>
          </ScrollReveal>

          <div className="relative mt-12">
            {/* Decorative connecting gradient rail on desktop */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-[16%] right-[16%] top-10 hidden h-[2px] bg-gradient-to-r from-[#F7E372] via-[#B5E2C3] to-[#F4C8DB] md:block"
            />
            <StaggerContainer className="grid gap-6 md:grid-cols-3" staggerMs={95}>
              {JOURNEY_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <SpotlightCard
                    key={item.step}
                    tilt={false}
                    spotlightColor="rgba(35, 42, 96, 0.06)"
                    className="rounded-[24px] border border-[#DFE3F0] bg-white p-7 shadow-[var(--shadow-soft)] hover:border-[#232A60]/25 hover:shadow-[var(--shadow-card)]"
                  >
                    <div className="relative z-10 space-y-4">
                      <div className="flex items-center justify-between">
                        <span
                          className={`flex h-12 w-12 items-center justify-center rounded-2xl text-[#14193D] shadow-xs ${item.pillBg}`}
                        >
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="font-[var(--font-display)] text-2xl font-extrabold text-[#232A60]/20">
                          {item.step}
                        </span>
                      </div>
                      <h3 className="text-lg font-extrabold text-[#14193D]">{item.title}</h3>
                      <p className="text-sm leading-relaxed text-[#565C80]">{item.description}</p>
                    </div>
                  </SpotlightCard>
                );
              })}
            </StaggerContainer>
          </div>
        </div>
      </section>

      {/* High-Contrast Midnight Navy Showcase Band */}
      <section className="mf-dark-band relative overflow-hidden py-16 text-white sm:py-20">
        <div
          aria-hidden="true"
          className="mf-orb-breathe pointer-events-none absolute -left-24 top-10 h-72 w-72 rounded-full bg-[#232A60]/80 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="mf-float-slow pointer-events-none absolute -right-20 bottom-0 h-64 w-64 rounded-full bg-[#F4C8DB]/15 blur-3xl"
        />
        <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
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
              <Button asChild variant="blush" size="sm" className="mf-btn-shine w-fit">
                <Link to="/auth/register">
                  Create patient account
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </ScrollReveal>

          <StaggerContainer className="mt-8 grid gap-5 md:grid-cols-3" staggerMs={85}>
            {DARK_BAND_CARDS.map((card) => (
              <SpotlightCard
                key={card.title}
                spotlightColor="rgba(255, 255, 255, 0.5)"
                className={`rounded-[24px] ${card.bg}`}
              >
                <div className="relative z-10 flex h-full flex-col justify-between p-6 text-[#14193D]">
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
                    <span className="text-xs font-medium text-[#232A60]/70">
                      {card.metricLabel}
                    </span>
                  </div>
                </div>
              </SpotlightCard>
            ))}
          </StaggerContainer>
        </div>
      </section>

      {/* Playful Bento Highlights Section */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-5 lg:grid-cols-2">
          <ScrollReveal direction="left">
            <SpotlightCard
              spotlightColor="rgba(255, 255, 255, 0.45)"
              className="h-full rounded-[28px] bg-[#F7E372]"
            >
              <div className="relative z-10 flex h-full flex-col justify-between p-8 text-[#14193D]">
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
                <Button asChild size="lg" className="mf-btn-shine mt-8 w-fit">
                  <Link to="/auth/register">
                    Create Patient Account
                    <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                  </Link>
                </Button>
              </div>
            </SpotlightCard>
          </ScrollReveal>

          <div className="grid gap-5">
            <ScrollReveal direction="right" delayMs={60}>
              <SpotlightCard
                spotlightColor="rgba(244, 200, 219, 0.25)"
                className="rounded-[28px] bg-[#232A60]"
              >
                <div className="relative z-10 flex flex-col justify-between p-7 text-white">
                  <div className="space-y-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-[#F4C8DB]">
                      <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                      Join Our Clinical Team
                    </span>
                    <h3 className="text-2xl font-extrabold text-white">
                      Doctor Onboarding & Schedules
                    </h3>
                  </div>
                  <Button asChild variant="blush" size="sm" className="mf-btn-shine mt-6 w-fit">
                    <Link to="/apply-doctor">
                      Apply as Doctor
                      <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                    </Link>
                  </Button>
                </div>
              </SpotlightCard>
            </ScrollReveal>

            <div className="grid gap-5 sm:grid-cols-2">
              <ScrollReveal direction="up" delayMs={100}>
                <SpotlightCard
                  spotlightColor="rgba(255, 255, 255, 0.48)"
                  className="rounded-[24px] bg-[#B5E2C3]"
                >
                  <div className="relative z-10 p-6 text-[#14193D]">
                    <p className="text-4xl font-extrabold">
                      <AnimatedCounter value={String(departments.length || 5)} />
                    </p>
                    <p className="mt-1 text-xs font-semibold text-[#14193D]/80">
                      Active Hospital Departments
                    </p>
                  </div>
                </SpotlightCard>
              </ScrollReveal>
              <ScrollReveal direction="up" delayMs={150}>
                <SpotlightCard
                  spotlightColor="rgba(255, 255, 255, 0.48)"
                  className="rounded-[24px] bg-[#F4C8DB]"
                >
                  <div className="relative z-10 p-6 text-[#14193D]">
                    <p className="text-4xl font-extrabold">
                      <AnimatedCounter value={String(doctors.length)} />
                    </p>
                    <p className="mt-1 text-xs font-semibold text-[#14193D]/80">
                      Active Doctors Accepting Bookings
                    </p>
                  </div>
                </SpotlightCard>
              </ScrollReveal>
            </div>
          </div>
        </div>
      </section>

      {/* Smooth Interactive FAQ Accordion */}
      <section className="bg-[#FBEAF2]/65 py-16 sm:py-20">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <ScrollReveal direction="up">
            <div className="text-center">
              <span className="inline-flex items-center rounded-full bg-white px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#232A60] shadow-xs">
                Common Questions
              </span>
              <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-[#14193D] sm:text-4xl">
                Everything you need to know
              </h2>
            </div>
          </ScrollReveal>

          <div className="mt-10 space-y-3">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className="overflow-hidden rounded-[20px] border border-[#DFE3F0] bg-white shadow-[var(--shadow-soft)] transition-colors hover:border-[#232A60]/30"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 px-6 py-4 text-left text-sm font-bold text-[#14193D] sm:text-base"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#232A60] transition-transform duration-300 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  <div className="mf-faq-grid" data-open={isOpen}>
                    <div className="mf-faq-inner">
                      <p className="px-6 pb-5 text-sm leading-relaxed text-[#565C80]">{item.a}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Final Animated CTA Banner */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
        <ScrollReveal direction="scale">
          <div className="mf-hero-gradient relative overflow-hidden rounded-[32px] px-6 py-12 text-center text-white shadow-[0_24px_60px_-24px_rgba(8,11,36,0.45)] sm:px-12 sm:py-16">
            <div
              aria-hidden="true"
              className="mf-orb-breathe pointer-events-none absolute -right-12 -top-12 h-64 w-64 rounded-full bg-[#F4C8DB]/28 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="mf-float pointer-events-none absolute -bottom-16 -left-12 h-64 w-64 rounded-full bg-[#B8D4F8]/22 blur-3xl"
            />
            <div className="relative z-10 mx-auto max-w-2xl space-y-5">
              <h2 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                Ready for calmer, connected care?
              </h2>
              <p className="text-sm leading-relaxed text-white/80 sm:text-base">
                Book an appointment in seconds, upload records securely, and receive timely
                reminders — all in one unified hospital platform.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Button asChild variant="blush" size="lg" className="mf-btn-shine px-7 font-bold">
                  <Link to="/auth/register">
                    Get started free
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  size="lg"
                  className="border-white/30 bg-white/10 text-white backdrop-blur-sm hover:border-[#F4C8DB] hover:bg-white/20 hover:text-white"
                >
                  <Link to="/auth/login">Sign in to Portal</Link>
                </Button>
              </div>
            </div>
          </div>
        </ScrollReveal>
      </section>
    </div>
  );
}
