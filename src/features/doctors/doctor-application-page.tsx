import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Info, Loader2, Stethoscope } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  doctorApplicationSchema,
  fetchActiveDepartments,
  submitDoctorApplication,
  type PublicDepartment,
} from '@/features/doctors/doctor-onboarding-api';

function extractZodErrors(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

export function DoctorApplicationPage() {
  const [departments, setDepartments] = useState<PublicDepartment[]>([]);
  const [deptLoading, setDeptLoading] = useState(true);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [qualifications, setQualifications] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [experienceYears, setExperienceYears] = useState('0');
  const [bio, setBio] = useState('');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<{ id: string; submitted_at: string } | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    const load = async () => {
      const res = await fetchActiveDepartments();
      if (!active) return;
      if (res.ok && res.data) {
        setDepartments(res.data);
      }
      setDeptLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsedExp = experienceYears.trim() === '' ? Number.NaN : Number(experienceYears);
    const parsed = doctorApplicationSchema.safeParse({
      fullName,
      email,
      phone,
      departmentId,
      specialty,
      qualifications,
      licenseNumber,
      experienceYears: parsedExp,
      bio,
    });

    if (!parsed.success) {
      setFieldErrors(extractZodErrors(parsed.error.issues));
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await submitDoctorApplication(parsed.data);
      if (!result.ok || !result.data) {
        setFormError(result.error ?? 'Application could not be submitted.');
        return;
      }

      setSubmittedRef({
        id: result.data.id,
        submitted_at: result.data.submitted_at,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submittedRef) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <Card className="border-[#DFE3F0]">
          <CardContent className="flex flex-col items-center space-y-5 p-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-secondary text-primary">
              <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold tracking-tight text-primary">
                Application received
              </h1>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Thank you for applying to join MediFlow. Your onboarding application is now queued
                for review by authorized hospital administration. Submitting an application does not
                create a Doctor Portal account automatically.
              </p>
            </div>
            <div className="w-full rounded-xl border border-border bg-background/80 px-4 py-3 text-xs">
              <p className="text-muted-foreground">Application Reference ID</p>
              <p className="mt-1 font-mono text-sm font-semibold text-primary">{submittedRef.id}</p>
            </div>
            <Button asChild>
              <Link to="/">Return to MediFlow home</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader
        badge={
          <Badge variant="mint">
            <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
            Doctor Onboarding
          </Badge>
        }
        title="Apply to join MediFlow"
        description="Submit your professional profile for hospital review. Only approved, provisioned doctors receive Doctor Portal access and appear in the active directory."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Professional Application</CardTitle>
          <CardDescription>
            Your medical registration number is reviewed privately by hospital administrators and
            remains hidden from public doctor profiles until disclosure policy is approved. Do not
            submit Aadhaar or PAN numbers.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
            {formError ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="fullName">Full name *</Label>
                <Input
                  id="fullName"
                  autoComplete="name"
                  placeholder="Dr. Full Name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  aria-invalid={Boolean(fieldErrors['fullName'])}
                />
                {fieldErrors['fullName'] ? (
                  <p className="text-xs text-[#9b1c1c]">{fieldErrors['fullName']}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email">Email address *</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="doctor@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={Boolean(fieldErrors['email'])}
                />
                {fieldErrors['email'] ? (
                  <p className="text-xs text-[#9b1c1c]">{fieldErrors['email']}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="phone">Mobile number *</Label>
                <Input
                  id="phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="+91 98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  aria-invalid={Boolean(fieldErrors['phone'])}
                />
                {fieldErrors['phone'] ? (
                  <p className="text-xs text-[#9b1c1c]">{fieldErrors['phone']}</p>
                ) : null}
              </div>
            </div>

            <div className="grid gap-4 border-t border-border/70 pt-5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="departmentId">Department *</Label>
                <select
                  id="departmentId"
                  disabled={deptLoading}
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  aria-invalid={Boolean(fieldErrors['departmentId'])}
                  className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  <option value="">
                    {deptLoading ? 'Loading departments…' : 'Select a department'}
                  </option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>
                {fieldErrors['departmentId'] ? (
                  <p className="text-xs text-[#9b1c1c]">{fieldErrors['departmentId']}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="specialty">Specialization *</Label>
                <Input
                  id="specialty"
                  placeholder="e.g., Interventional Cardiology"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  aria-invalid={Boolean(fieldErrors['specialty'])}
                />
                {fieldErrors['specialty'] ? (
                  <p className="text-xs text-[#9b1c1c]">{fieldErrors['specialty']}</p>
                ) : null}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="qualifications">Qualifications *</Label>
                <Input
                  id="qualifications"
                  placeholder="e.g., MBBS, MD (General Medicine)"
                  value={qualifications}
                  onChange={(e) => setQualifications(e.target.value)}
                  aria-invalid={Boolean(fieldErrors['qualifications'])}
                />
                {fieldErrors['qualifications'] ? (
                  <p className="text-xs text-[#9b1c1c]">{fieldErrors['qualifications']}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="licenseNumber">Medical registration number *</Label>
                <Input
                  id="licenseNumber"
                  placeholder="e.g., KMC-12345"
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  aria-invalid={Boolean(fieldErrors['licenseNumber'])}
                />
                {fieldErrors['licenseNumber'] ? (
                  <p className="text-xs text-[#9b1c1c]">{fieldErrors['licenseNumber']}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="experienceYears">Years of experience *</Label>
                <Input
                  id="experienceYears"
                  type="number"
                  min={0}
                  max={70}
                  value={experienceYears}
                  onChange={(e) => setExperienceYears(e.target.value)}
                  aria-invalid={Boolean(fieldErrors['experienceYears'])}
                />
                {fieldErrors['experienceYears'] ? (
                  <p className="text-xs text-[#9b1c1c]">{fieldErrors['experienceYears']}</p>
                ) : null}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="bio">Professional summary (optional)</Label>
                <textarea
                  id="bio"
                  rows={3}
                  placeholder="Brief overview of your clinical focus and experience."
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="flex w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-invalid={Boolean(fieldErrors['bio'])}
                />
                {fieldErrors['bio'] ? (
                  <p className="text-xs text-[#9b1c1c]">{fieldErrors['bio']}</p>
                ) : null}
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary/35 p-4 text-xs leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <p>
                <span className="font-semibold text-primary">
                  Optional photo & credential proof uploads:
                </span>{' '}
                Secure private file upload (signed URLs) will be connected in the Document
                Management phase (Phase 11). You may submit your application without uploading
                files; hospital administration will follow its credential verification procedure
                once finalized.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border/70 pt-5">
              <Button asChild type="button" variant="outline">
                <Link to="/">Cancel</Link>
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Submitting application…
                  </>
                ) : (
                  'Submit application'
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
