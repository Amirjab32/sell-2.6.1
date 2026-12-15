import { toAsciiDigits } from '../src/lib/format';
import type { CustomerProfile } from '../src/types/catalog';
import { constantTimeEqual } from './auth';
import type { D1DatabaseLike, ServerEnvConfig } from './db-types';
import { ensureCustomerAndOrderSchema } from './schema-compat';

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_COOLDOWN_MS = 30 * 1000; // 30 seconds between requests
const OTP_MAX_ATTEMPTS = 5;
const CUSTOMER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const CUSTOMER_SESSION_COOKIE_NAME = 'exo_cust_sid';

const textEncoder = new TextEncoder();

interface CustomerRow {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  province: string;
  city: string;
  address: string;
  postal_code: string;
  created_at: string;
  updated_at: string;
}

interface CustomerOtpRow {
  id: string;
  email: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  const num = 100_000 + (arr[0] % 900_000);
  return String(num);
}

function generateRandomId(prefix: string): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `${prefix}_${bytesToHex(bytes)}`;
}

export function normalizeEmail(rawEmail: unknown): string | null {
  if (typeof rawEmail !== 'string') return null;
  const trimmed = rawEmail.trim().toLowerCase();
  if (!trimmed || trimmed.length > 160) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) return null;
  return trimmed;
}

export function normalizeIranMobile(rawPhone: unknown): string | null {
  if (typeof rawPhone !== 'string') return null;
  const digits = toAsciiDigits(rawPhone).replace(/[\s\-().]/g, '');
  if (/^09\d{9}$/.test(digits)) return digits;
  if (/^\+989\d{9}$/.test(digits)) return `0${digits.slice(3)}`;
  if (/^989\d{9}$/.test(digits)) return `0${digits.slice(2)}`;
  if (/^9\d{9}$/.test(digits)) return `0${digits}`;
  return null;
}

export function normalizePostalCode(rawPostal: unknown): string | null {
  if (typeof rawPostal !== 'string') return null;
  const digits = toAsciiDigits(rawPostal).replace(/[\s\-]/g, '');
  if (!/^\d{10}$/.test(digits)) return null;
  return digits;
}

function mapCustomerRow(row: CustomerRow): CustomerProfile {
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name || '',
    phone: row.phone || '',
    province: row.province || '',
    city: row.city || '',
    address: row.address || '',
    postal_code: row.postal_code || '',
  };
}

async function sendOtpEmail(
  env: ServerEnvConfig,
  email: string,
  code: string,
  fetchImpl: typeof fetch
): Promise<
  | { ok: true; delivery: 'resend' | 'brevo' | 'dev_preview'; devCode?: string }
  | { ok: false; status: number; error: string }
> {
  const resendKey = env.RESEND_API_KEY?.trim();
  const brevoKey = env.BREVO_API_KEY?.trim();
  const fromEmail = env.EMAIL_FROM?.trim() || 'Exo Tech <onboarding@resend.dev>';

  const subject = `کد تایید ورود به اگزو تک: ${code}`;
  const html = `
    <div dir="rtl" style="font-family: Tahoma, Arial, sans-serif; line-height: 1.8; color: #1e293b; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; color: #059669;">فروشگاه تخصصی اگزو تک</h2>
      <p style="margin: 0 0 16px;">کد یک‌بارمصرف تایید حساب کاربری شما:</p>
      <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; text-align: center; padding: 14px; background: #f1f5f9; border-radius: 10px; color: #0f172a;">
        ${code}
      </div>
      <p style="margin: 16px 0 0; font-size: 13px; color: #64748b;">این کد تا ۱۰ دقیقه معتبر است. اگر شما این درخواست را ثبت نکرده‌اید، این پیام را نادیده بگیرید.</p>
    </div>
  `.trim();

  if (resendKey) {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject,
        html,
      }),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 502,
        error: 'ارسال ایمیل کد تایید با خطا مواجه شد. لطفاً دقایقی دیگر تلاش کنید.',
      };
    }
    return { ok: true, delivery: 'resend' };
  }

  if (brevoKey) {
    const senderEmailMatch = fromEmail.match(/<([^>]+)>/);
    const senderEmail = senderEmailMatch ? senderEmailMatch[1] : fromEmail;
    const senderName = senderEmailMatch ? fromEmail.replace(/<[^>]+>/, '').trim() || 'Exo Tech' : 'Exo Tech';

    const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email }],
        subject,
        htmlContent: html,
      }),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 502,
        error: 'ارسال ایمیل کد تایید با خطا مواجه شد. لطفاً دقایقی دیگر تلاش کنید.',
      };
    }
    return { ok: true, delivery: 'brevo' };
  }

  if ((env.APP_ENV || '').toLowerCase() === 'production') {
    return {
      ok: false,
      status: 503,
      error: 'سرویس ارسال ایمیل (RESEND_API_KEY یا BREVO_API_KEY) در سرور پیکربندی نشده است.',
    };
  }

  return { ok: true, delivery: 'dev_preview', devCode: code };
}

export async function requestCustomerOtp(
  db: D1DatabaseLike,
  env: ServerEnvConfig,
  rawEmail: unknown,
  fetchImpl: typeof fetch = fetch
): Promise<
  | { ok: true; email: string; delivery: 'resend' | 'brevo' | 'dev_preview'; expiresInSeconds: number; devCode?: string }
  | { ok: false; status: number; error: string }
> {
  await ensureCustomerAndOrderSchema(db);

  const email = normalizeEmail(rawEmail);
  if (!email) {
    return { ok: false, status: 400, error: 'لطفاً یک نشانی ایمیل معتبر وارد کنید.' };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const recentOtp = await db
    .prepare(
      'SELECT created_at FROM customer_otps WHERE email = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1'
    )
    .bind(email, nowIso)
    .first<{ created_at: string }>();

  if (recentOtp) {
    const createdMs = Date.parse(recentOtp.created_at);
    if (Number.isFinite(createdMs) && nowMs - createdMs < OTP_COOLDOWN_MS) {
      return {
        ok: false,
        status: 429,
        error: 'کد تایید به‌تازگی ارسال شده است. لطفاً ۳۰ ثانیه صبر کنید.',
      };
    }
  }

  const code = generateSixDigitOtp();
  const codeHash = await sha256Hex(`${email}:${code}`);
  const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();
  const otpId = generateRandomId('otp');

  // Send email before invalidating prior active OTPs
  const emailResult = await sendOtpEmail(env, email, code, fetchImpl);
  if (emailResult.ok === false) {
    return emailResult;
  }

  // Prune old OTPs for this email and store the newly issued hashed OTP
  await db
    .prepare('UPDATE customer_otps SET used_at = ? WHERE email = ? AND used_at IS NULL')
    .bind(nowIso, email)
    .run();

  await db
    .prepare(
      `INSERT INTO customer_otps (id, email, code_hash, attempts, expires_at, used_at, created_at)
       VALUES (?, ?, ?, 0, ?, NULL, ?)`
    )
    .bind(otpId, email, codeHash, expiresAt, nowIso)
    .run();

  return {
    ok: true,
    email,
    delivery: emailResult.delivery,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    ...(emailResult.devCode ? { devCode: emailResult.devCode } : {}),
  };
}

export async function verifyCustomerOtp(
  db: D1DatabaseLike,
  rawEmail: unknown,
  rawCode: unknown
): Promise<
  | { ok: true; sessionToken: string; expiresAt: string; customer: CustomerProfile }
  | { ok: false; status: number; error: string }
> {
  await ensureCustomerAndOrderSchema(db);

  const email = normalizeEmail(rawEmail);
  if (!email) {
    return { ok: false, status: 400, error: 'نشانی ایمیل نامعتبر است.' };
  }

  const cleanCode =
    typeof rawCode === 'string' || typeof rawCode === 'number'
      ? toAsciiDigits(String(rawCode)).replace(/\s+/g, '')
      : '';
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, status: 400, error: 'کد تایید باید ۶ رقم باشد.' };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const otpRow = await db
    .prepare(
      'SELECT id, email, code_hash, attempts, expires_at, used_at, created_at FROM customer_otps WHERE email = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1'
    )
    .bind(email, nowIso)
    .first<CustomerOtpRow>();

  if (!otpRow) {
    return { ok: false, status: 401, error: 'کد تایید منقضی شده یا نامعتبر است. کد جدید دریافت کنید.' };
  }

  if (Number(otpRow.attempts ?? 0) >= OTP_MAX_ATTEMPTS) {
    await db.prepare('UPDATE customer_otps SET used_at = ? WHERE id = ?').bind(nowIso, otpRow.id).run();
    return { ok: false, status: 429, error: 'تعداد تلاش‌های اشتباه بیش از حد مجاز بود. لطفاً کد جدید بگیرید.' };
  }

  const candidateHash = await sha256Hex(`${email}:${cleanCode}`);
  if (!constantTimeEqual(candidateHash, otpRow.code_hash)) {
    const nextAttempts = Number(otpRow.attempts ?? 0) + 1;
    await db
      .prepare('UPDATE customer_otps SET attempts = ?, used_at = ? WHERE id = ?')
      .bind(nextAttempts, nextAttempts >= OTP_MAX_ATTEMPTS ? nowIso : null, otpRow.id)
      .run();
    return { ok: false, status: 401, error: 'کد تایید واردشده صحیح نیست.' };
  }

  // Atomic consumption of OTP
  const consumeRes = await db
    .prepare('UPDATE customer_otps SET used_at = ? WHERE id = ? AND used_at IS NULL')
    .bind(nowIso, otpRow.id)
    .run();

  if (Number(consumeRes.meta.changes ?? 0) === 0) {
    return { ok: false, status: 401, error: 'این کد قبلاً استفاده شده است.' };
  }

  let customerRow = await db
    .prepare(
      'SELECT id, email, full_name, phone, province, city, address, postal_code, created_at, updated_at FROM customers WHERE email = ? LIMIT 1'
    )
    .bind(email)
    .first<CustomerRow>();

  if (!customerRow) {
    const newId = generateRandomId('cust');
    await db
      .prepare(
        `INSERT OR IGNORE INTO customers (
          id, email, full_name, phone, province, city, address, postal_code, created_at, updated_at
        ) VALUES (?, ?, '', '', '', '', '', '', ?, ?)`
      )
      .bind(newId, email, nowIso, nowIso)
      .run();

    customerRow = await db
      .prepare(
        'SELECT id, email, full_name, phone, province, city, address, postal_code, created_at, updated_at FROM customers WHERE email = ? LIMIT 1'
      )
      .bind(email)
      .first<CustomerRow>();
  }

  if (!customerRow) {
    return { ok: false, status: 500, error: 'خطا در ایجاد حساب کاربری.' };
  }

  const rawBytes = new Uint8Array(32);
  crypto.getRandomValues(rawBytes);
  const sessionToken = bytesToBase64Url(rawBytes);
  const tokenHash = await sha256Hex(sessionToken);
  const expiresAt = new Date(nowMs + CUSTOMER_SESSION_TTL_MS).toISOString();

  await db.prepare('DELETE FROM customer_sessions WHERE expires_at <= ?').bind(nowIso).run();
  await db
    .prepare('INSERT INTO customer_sessions (token_hash, customer_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(tokenHash, customerRow.id, nowIso, expiresAt)
    .run();

  return {
    ok: true,
    sessionToken,
    expiresAt,
    customer: mapCustomerRow(customerRow),
  };
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function extractCustomerSession(request: Request): {
  token: string | null;
  source: 'header' | 'cookie' | 'none';
} {
  const xCustomerSession = request.headers.get('X-Customer-Session');
  if (xCustomerSession && xCustomerSession.trim()) {
    return { token: xCustomerSession.trim(), source: 'header' };
  }

  const authHeader = request.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) {
      return { token: bearer, source: 'header' };
    }
  }

  const cookies = parseCookieHeader(request.headers.get('Cookie'));
  const cookieToken = cookies[CUSTOMER_SESSION_COOKIE_NAME];
  if (cookieToken && cookieToken.trim()) {
    return { token: cookieToken.trim(), source: 'cookie' };
  }

  return { token: null, source: 'none' };
}

function isSameOriginMutation(request: Request): boolean {
  if (request.headers.get('X-Requested-With')) {
    return true;
  }
  const originHeader = request.headers.get('Origin');
  if (!originHeader) return false;
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const expectedHost = (
      request.headers.get('X-Forwarded-Host')?.split(',')[0]?.trim() ||
      request.headers.get('Host')?.split(',')[0]?.trim() ||
      new URL(request.url).host
    ).toLowerCase();
    return Boolean(originHost && expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

export async function verifyCustomerSession(
  request: Request,
  db: D1DatabaseLike
): Promise<
  | { authenticated: true; customer: CustomerProfile; source: 'header' | 'cookie' }
  | { authenticated: false; status: 401; error: string }
> {
  await ensureCustomerAndOrderSchema(db);

  const { token, source } = extractCustomerSession(request);
  if (!token) {
    return {
      authenticated: false,
      status: 401,
      error: 'برای ادامه، ابتدا با ایمیل خود وارد حساب کاربری شوید.',
    };
  }

  const method = request.method.toUpperCase();
  if (source === 'cookie' && method !== 'GET' && method !== 'HEAD' && !isSameOriginMutation(request)) {
    return {
      authenticated: false,
      status: 401,
      error: 'اعتبارسنجی درخواست ناموفق بود.',
    };
  }

  const tokenHash = await sha256Hex(token);
  const nowIso = new Date().toISOString();

  const row = await db
    .prepare(
      `SELECT c.id, c.email, c.full_name, c.phone, c.province, c.city, c.address, c.postal_code, c.created_at, c.updated_at
       FROM customer_sessions s
       INNER JOIN customers c ON c.id = s.customer_id
       WHERE s.token_hash = ? AND s.expires_at > ?
       LIMIT 1`
    )
    .bind(tokenHash, nowIso)
    .first<CustomerRow>();

  if (!row) {
    return {
      authenticated: false,
      status: 401,
      error: 'نشست کاربری شما منقضی شده است. لطفاً دوباره وارد شوید.',
    };
  }

  return {
    authenticated: true,
    customer: mapCustomerRow(row),
    source: source === 'cookie' ? 'cookie' : 'header',
  };
}

export async function logoutCustomerSession(request: Request, db: D1DatabaseLike): Promise<void> {
  await ensureCustomerAndOrderSchema(db);
  const { token } = extractCustomerSession(request);
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  await db.prepare('DELETE FROM customer_sessions WHERE token_hash = ?').bind(tokenHash).run();
}

export async function updateCustomerProfile(
  db: D1DatabaseLike,
  customerId: string,
  rawInput: unknown
): Promise<{ ok: true; customer: CustomerProfile } | { ok: false; status: number; error: string }> {
  await ensureCustomerAndOrderSchema(db);

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { ok: false, status: 400, error: 'اطلاعات پروفایل نامعتبر است.' };
  }

  const body = rawInput as Record<string, unknown>;
  const fullName = typeof body.full_name === 'string' ? body.full_name.trim().slice(0, 100) : '';
  const province = typeof body.province === 'string' ? body.province.trim().slice(0, 60) : '';
  const city = typeof body.city === 'string' ? body.city.trim().slice(0, 60) : '';
  const address = typeof body.address === 'string' ? body.address.trim().slice(0, 400) : '';

  let phone = '';
  if (typeof body.phone === 'string' && body.phone.trim()) {
    const normalized = normalizeIranMobile(body.phone);
    if (!normalized) {
      return { ok: false, status: 400, error: 'شماره موبایل باید با 09 شروع شود و ۱۱ رقم باشد.' };
    }
    phone = normalized;
  }

  let postalCode = '';
  if (typeof body.postal_code === 'string' && body.postal_code.trim()) {
    const normalized = normalizePostalCode(body.postal_code);
    if (!normalized) {
      return { ok: false, status: 400, error: 'کد پستی باید دقیقاً ۱۰ رقم باشد.' };
    }
    postalCode = normalized;
  }

  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE customers
       SET full_name = ?, phone = ?, province = ?, city = ?, address = ?, postal_code = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(fullName, phone, province, city, address, postalCode, nowIso, customerId)
    .run();

  const updated = await db
    .prepare(
      'SELECT id, email, full_name, phone, province, city, address, postal_code, created_at, updated_at FROM customers WHERE id = ? LIMIT 1'
    )
    .bind(customerId)
    .first<CustomerRow>();

  if (!updated) {
    return { ok: false, status: 404, error: 'حساب کاربری یافت نشد.' };
  }

  return { ok: true, customer: mapCustomerRow(updated) };
}

export function buildCustomerSessionCookie(
  token: string,
  request: Request,
  maxAgeSeconds = Math.floor(CUSTOMER_SESSION_TTL_MS / 1000)
): string {
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const isHttps = forwardedProto === 'https' || request.url.startsWith('https://');
  if (isHttps) {
    return `${CUSTOMER_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`;
  }
  return `${CUSTOMER_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax`;
}
