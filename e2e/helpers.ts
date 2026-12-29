import { execFileSync } from 'node:child_process';

export const LOCAL_API_URL = 'http://127.0.0.1:54321';
export const LOCAL_MAILPIT_URL = 'http://127.0.0.1:54324';
export const LOCAL_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
export const LOCAL_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

export function runSql(sql: string): string {
  return execFileSync('psql', [LOCAL_DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', sql], {
    encoding: 'utf8',
  }).trim();
}

export async function clearMailpit(): Promise<void> {
  await fetch(`${LOCAL_MAILPIT_URL}/api/v1/messages`, { method: 'DELETE' });
}

interface MailpitSummary {
  ID: string;
  To: Array<{ Address: string }>;
  Subject: string;
}

export async function waitForEmailLink(
  recipientEmail: string,
  subjectHint: string,
  timeoutMs = 15_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  const target = recipientEmail.toLowerCase();

  while (Date.now() < deadline) {
    const res = await fetch(`${LOCAL_MAILPIT_URL}/api/v1/messages`);
    if (res.ok) {
      const payload = (await res.json()) as { messages?: MailpitSummary[] };
      const match = (payload.messages ?? []).find(
        (m) =>
          m.To.some((t) => t.Address.toLowerCase() === target) &&
          m.Subject.toLowerCase().includes(subjectHint.toLowerCase()),
      );

      if (match) {
        const msgRes = await fetch(`${LOCAL_MAILPIT_URL}/api/v1/message/${match.ID}`);
        const msg = (await msgRes.json()) as { HTML?: string; Text?: string };
        const body = msg.HTML ?? msg.Text ?? '';
        const unescaped = body.replaceAll('&amp;', '&');
        const linkMatch = unescaped.match(
          /http:\/\/127\.0\.0\.1:54321\/auth\/v1\/verify[^\s"'<>]+/,
        );
        if (linkMatch?.[0]) {
          return linkMatch[0];
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }

  throw new Error(`Timed out waiting for "${subjectHint}" email to ${recipientEmail} in Mailpit.`);
}

export async function createLocalUser(params: {
  email: string;
  password: string;
  fullName: string;
  dob?: string;
  phone?: string;
  confirmEmail?: boolean;
}): Promise<string> {
  const res = await fetch(`${LOCAL_API_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: {
      apikey: LOCAL_ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: params.email,
      password: params.password,
      data: {
        full_name: params.fullName,
        date_of_birth: params.dob ?? '1992-04-15',
        phone: params.phone ?? '+91 98000 12345',
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Failed to create local synthetic user ${params.email}: ${await res.text()}`);
  }

  const data = (await res.json()) as { id?: string; user?: { id?: string } };
  const userId = data.user?.id ?? data.id;
  if (!userId) {
    throw new Error(`Missing user ID for ${params.email}`);
  }

  if (params.confirmEmail !== false) {
    runSql(`UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${userId}';`);
  }

  return userId;
}
