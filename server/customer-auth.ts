import { toAsciiDigits } from '../src/lib/format';
import type { CustomerAddress, CustomerProfile } from '../src/types/catalog';
import { constantTimeEqual } from './auth';
import type { D1DatabaseLike, ServerEnvConfig } from './db-types';
import { ensureCustomerAndOrderSchema } from './schema-compat';

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_COOLDOWN_MS = 30 * 1000; // 30 seconds between requests
const OTP_MAX_ATTEMPTS = 5;
const CUSTOMER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const CUSTOMER_SESSION_COOKIE_NAME = 'exo_cust_sid';

const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const DERIVED_KEY_BITS = 256;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const MAX_ADDRESSES_PER_CUSTOMER = 20;

export type OtpPurpose = 'login' | 'register' | 'reset_password';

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
  password_hash?: string | null;
  password_salt?: string | null;
  created_at: string;
  updated_at: string;
}

interface CustomerOtpRow {
  id: string;
  email: string;
  code_hash: string;
  purpose?: string | null;
  attempts: number;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

interface CustomerAddressRow {
  id: string;
  customer_id: string;
  title: string;
  recipient_name: string;
  recipient_phone: string;
  province: string;
  city: string;
  address: string;
  postal_code: string;
  is_default: number;
  created_at: string;
  updated_at: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) {
    return null;
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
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

async function derivePasswordHashHex(
  password: string,
  saltBytes: Uint8Array,
  iterations = PBKDF2_ITERATIONS
): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const saltCopy = new Uint8Array(saltBytes.length);
  saltCopy.set(saltBytes);

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltCopy,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    DERIVED_KEY_BITS
  );

  return bytesToHex(new Uint8Array(derivedBits));
}

export async function hashCustomerPassword(
  password: string
): Promise<{ hashHex: string; saltHex: string }> {
  const saltBytes = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(saltBytes);
  const saltHex = bytesToHex(saltBytes);
  const hashHex = await derivePasswordHashHex(password, saltBytes, PBKDF2_ITERATIONS);
  return { hashHex, saltHex };
}

export async function verifyCustomerPassword(
  password: string,
  saltHex: string,
  storedHashHex: string
): Promise<boolean> {
  const saltBytes = hexToBytes(saltHex);
  const expectedHash = storedHashHex.trim().toLowerCase();
  if (!saltBytes || !expectedHash) {
    return false;
  }
  const candidateHashHex = await derivePasswordHashHex(password, saltBytes, PBKDF2_ITERATIONS);
  return constantTimeEqual(candidateHashHex, expectedHash);
}

function validateCustomerPasswordPolicy(
  rawPassword: unknown
): { ok: true; password: string } | { ok: false; error: string } {
  if (typeof rawPassword !== 'string' || !rawPassword) {
    return { ok: false, error: 'وارد کردن رمز عبور الزامی است.' };
  }
  if (rawPassword.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' };
  }
  if (rawPassword.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, error: 'طول رمز عبور بیش از حد مجاز است.' };
  }
  return { ok: true, password: rawPassword };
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
    has_password: Boolean(row.password_hash && row.password_salt),
  };
}

function mapAddressRow(row: CustomerAddressRow): CustomerAddress {
  return {
    id: row.id,
    customer_id: row.customer_id,
    title: row.title || '',
    recipient_name: row.recipient_name,
    recipient_phone: row.recipient_phone,
    province: row.province,
    city: row.city,
    address: row.address,
    postal_code: row.postal_code,
    is_default: Number(row.is_default) === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function createCustomerSession(
  db: D1DatabaseLike,
  customerId: string
): Promise<{ sessionToken: string; expiresAt: string }> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const rawBytes = new Uint8Array(32);
  crypto.getRandomValues(rawBytes);
  const sessionToken = bytesToBase64Url(rawBytes);
  const tokenHash = await sha256Hex(sessionToken);
  const expiresAt = new Date(nowMs + CUSTOMER_SESSION_TTL_MS).toISOString();

  await db.prepare('DELETE FROM customer_sessions WHERE expires_at <= ?').bind(nowIso).run();
  await db
    .prepare('INSERT INTO customer_sessions (token_hash, customer_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(tokenHash, customerId, nowIso, expiresAt)
    .run();

  return { sessionToken, expiresAt };
}

function parseOtpPurpose(rawPurpose: unknown): { ok: true; purpose: OtpPurpose } | { ok: false; error: string } {
  if (rawPurpose === undefined || rawPurpose === null || rawPurpose === '') {
    return { ok: true, purpose: 'login' };
  }
  if (rawPurpose === 'login' || rawPurpose === 'register' || rawPurpose === 'reset_password') {
    return { ok: true, purpose: rawPurpose };
  }
  return { ok: false, error: 'نوع درخواست کد تایید نامعتبر است.' };
}

async function sendOtpEmail(
  env: ServerEnvConfig,
  email: string,
  code: string,
  purpose: OtpPurpose,
  fetchImpl: typeof fetch
): Promise<
  | { ok: true; delivery: 'resend' | 'brevo' | 'dev_preview'; devCode?: string }
  | { ok: false; status: number; error: string }
> {
  const resendKey = env.RESEND_API_KEY?.trim();
  const brevoKey = env.BREVO_API_KEY?.trim();
  const fromEmail = env.EMAIL_FROM?.trim() || 'Exo Tech <onboarding@resend.dev>';

  const subject =
    purpose === 'register'
      ? `کد تایید ثبت‌نام در اگزو تک: ${code}`
      : purpose === 'reset_password'
        ? `کد تایید بازیابی رمز عبور اگزو تک: ${code}`
        : `کد تایید ورود به اگزو تک: ${code}`;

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
  fetchImpl: typeof fetch = fetch,
  rawPurpose?: unknown
): Promise<
  | { ok: true; email: string; delivery: 'resend' | 'brevo' | 'dev_preview'; expiresInSeconds: number; devCode?: string }
  | { ok: false; status: number; error: string }
> {
  await ensureCustomerAndOrderSchema(db);

  const email = normalizeEmail(rawEmail);
  if (!email) {
    return { ok: false, status: 400, error: 'لطفاً یک نشانی ایمیل معتبر وارد کنید.' };
  }

  const parsedPurpose = parseOtpPurpose(rawPurpose);
  if (parsedPurpose.ok === false) {
    return { ok: false, status: 400, error: parsedPurpose.error };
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
  const emailResult = await sendOtpEmail(env, email, code, parsedPurpose.purpose, fetchImpl);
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
      `INSERT INTO customer_otps (id, email, code_hash, purpose, attempts, expires_at, used_at, created_at)
       VALUES (?, ?, ?, ?, 0, ?, NULL, ?)`
    )
    .bind(otpId, email, codeHash, parsedPurpose.purpose, expiresAt, nowIso)
    .run();

  return {
    ok: true,
    email,
    delivery: emailResult.delivery,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    ...(emailResult.devCode ? { devCode: emailResult.devCode } : {}),
  };
}

async function verifyAndConsumeCustomerOtp(
  db: D1DatabaseLike,
  email: string,
  rawCode: unknown,
  allowedPurposes: OtpPurpose[]
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const cleanCode =
    typeof rawCode === 'string' || typeof rawCode === 'number'
      ? toAsciiDigits(String(rawCode)).replace(/\s+/g, '')
      : '';
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, status: 400, error: 'کد تایید باید ۶ رقم باشد.' };
  }

  const nowIso = new Date().toISOString();

  const otpRow = await db
    .prepare(
      'SELECT id, email, code_hash, purpose, attempts, expires_at, used_at, created_at FROM customer_otps WHERE email = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1'
    )
    .bind(email, nowIso)
    .first<CustomerOtpRow>();

  if (!otpRow) {
    return { ok: false, status: 401, error: 'کد تایید منقضی شده یا نامعتبر است. کد جدید دریافت کنید.' };
  }

  const otpPurpose = (otpRow.purpose || 'login') as OtpPurpose;
  if (!allowedPurposes.includes(otpPurpose)) {
    return { ok: false, status: 401, error: 'کد تایید برای این عملیات معتبر نیست. لطفاً کد جدید دریافت کنید.' };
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

  return { ok: true };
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

  const otpResult = await verifyAndConsumeCustomerOtp(db, email, rawCode, ['login']);
  if (otpResult.ok === false) {
    return otpResult;
  }

  const nowIso = new Date().toISOString();

  let customerRow = await db
    .prepare(
      'SELECT id, email, full_name, phone, province, city, address, postal_code, password_hash, password_salt, created_at, updated_at FROM customers WHERE email = ? LIMIT 1'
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
        'SELECT id, email, full_name, phone, province, city, address, postal_code, password_hash, password_salt, created_at, updated_at FROM customers WHERE email = ? LIMIT 1'
      )
      .bind(email)
      .first<CustomerRow>();
  }

  if (!customerRow) {
    return { ok: false, status: 500, error: 'خطا در ایجاد حساب کاربری.' };
  }

  const session = await createCustomerSession(db, customerRow.id);

  return {
    ok: true,
    sessionToken: session.sessionToken,
    expiresAt: session.expiresAt,
    customer: mapCustomerRow(customerRow),
  };
}

export async function registerCustomerWithPassword(
  db: D1DatabaseLike,
  rawInput: unknown
): Promise<
  | { ok: true; sessionToken: string; expiresAt: string; customer: CustomerProfile }
  | { ok: false; status: number; error: string }
> {
  await ensureCustomerAndOrderSchema(db);

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { ok: false, status: 400, error: 'ساختار اطلاعات ثبت‌نام نامعتبر است.' };
  }

  const body = rawInput as Record<string, unknown>;
  const email = normalizeEmail(body.email);
  if (!email) {
    return { ok: false, status: 400, error: 'لطفاً یک نشانی ایمیل معتبر وارد کنید.' };
  }

  const rawFullName =
    typeof body.fullName === 'string'
      ? body.fullName
      : typeof body.full_name === 'string'
        ? body.full_name
        : '';
  const fullName = rawFullName.trim().slice(0, 100);
  if (fullName.length < 2) {
    return { ok: false, status: 400, error: 'نام و نام خانوادگی باید حداقل ۲ کاراکتر باشد.' };
  }

  let phone = '';
  if (typeof body.phone === 'string' && body.phone.trim()) {
    const normalizedPhone = normalizeIranMobile(body.phone);
    if (!normalizedPhone) {
      return { ok: false, status: 400, error: 'شماره موبایل معتبر ایرانی (مانند 09123456789) وارد کنید.' };
    }
    phone = normalizedPhone;
  }

  const passwordPolicy = validateCustomerPasswordPolicy(body.password);
  if (passwordPolicy.ok === false) {
    return { ok: false, status: 400, error: passwordPolicy.error };
  }

  const existing = await db
    .prepare('SELECT id, password_hash, password_salt FROM customers WHERE email = ? LIMIT 1')
    .bind(email)
    .first<{ id: string; password_hash: string | null; password_salt: string | null }>();

  if (existing && existing.password_hash && existing.password_salt) {
    return {
      ok: false,
      status: 409,
      error: 'حسابی با این ایمیل قبلاً ثبت شده است. لطفاً با رمز عبور وارد شوید.',
    };
  }

  const otpResult = await verifyAndConsumeCustomerOtp(db, email, body.code, ['register', 'login']);
  if (otpResult.ok === false) {
    return otpResult;
  }

  const { hashHex, saltHex } = await hashCustomerPassword(passwordPolicy.password);
  const nowIso = new Date().toISOString();

  let customerId: string;
  if (existing) {
    customerId = existing.id;
    await db
      .prepare(
        `UPDATE customers
         SET full_name = ?,
             phone = CASE WHEN ? != '' THEN ? ELSE phone END,
             password_hash = ?,
             password_salt = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .bind(fullName, phone, phone, hashHex, saltHex, nowIso, existing.id)
      .run();
  } else {
    customerId = generateRandomId('cust');
    await db
      .prepare(
        `INSERT INTO customers (
          id, email, full_name, phone, province, city, address, postal_code, password_hash, password_salt, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', '', '', '', ?, ?, ?, ?)`
      )
      .bind(customerId, email, fullName, phone, hashHex, saltHex, nowIso, nowIso)
      .run();
  }

  const customerRow = await db
    .prepare(
      'SELECT id, email, full_name, phone, province, city, address, postal_code, password_hash, password_salt, created_at, updated_at FROM customers WHERE id = ? LIMIT 1'
    )
    .bind(customerId)
    .first<CustomerRow>();

  if (!customerRow) {
    return { ok: false, status: 500, error: 'خطا در ایجاد حساب کاربری.' };
  }

  const session = await createCustomerSession(db, customerRow.id);

  return {
    ok: true,
    sessionToken: session.sessionToken,
    expiresAt: session.expiresAt,
    customer: mapCustomerRow(customerRow),
  };
}

export async function loginCustomerWithPassword(
  db: D1DatabaseLike,
  rawInput: unknown
): Promise<
  | { ok: true; sessionToken: string; expiresAt: string; customer: CustomerProfile }
  | { ok: false; status: number; error: string }
> {
  await ensureCustomerAndOrderSchema(db);

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { ok: false, status: 400, error: 'ساختار اطلاعات ورود نامعتبر است.' };
  }

  const body = rawInput as Record<string, unknown>;
  const email = normalizeEmail(body.email);
  if (!email) {
    return { ok: false, status: 400, error: 'لطفاً یک نشانی ایمیل معتبر وارد کنید.' };
  }

  if (typeof body.password !== 'string' || !body.password) {
    return { ok: false, status: 400, error: 'وارد کردن رمز عبور الزامی است.' };
  }

  const customerRow = await db
    .prepare(
      'SELECT id, email, full_name, phone, province, city, address, postal_code, password_hash, password_salt, created_at, updated_at FROM customers WHERE email = ? LIMIT 1'
    )
    .bind(email)
    .first<CustomerRow>();

  if (!customerRow) {
    return { ok: false, status: 404, error: 'حسابی با این ایمیل یافت نشد' };
  }

  if (!customerRow.password_hash || !customerRow.password_salt) {
    return {
      ok: false,
      status: 400,
      error: 'برای این حساب هنوز رمز عبور تنظیم نشده است. لطفاً با کد یک‌بارمصرف وارد شوید یا از بازیابی رمز استفاده کنید.',
    };
  }

  const valid = await verifyCustomerPassword(
    body.password,
    customerRow.password_salt,
    customerRow.password_hash
  );
  if (!valid) {
    return { ok: false, status: 401, error: 'ایمیل یا رمز عبور اشتباه است.' };
  }

  const session = await createCustomerSession(db, customerRow.id);

  return {
    ok: true,
    sessionToken: session.sessionToken,
    expiresAt: session.expiresAt,
    customer: mapCustomerRow(customerRow),
  };
}

export async function resetCustomerPassword(
  db: D1DatabaseLike,
  rawInput: unknown
): Promise<
  | { ok: true; sessionToken: string; expiresAt: string; customer: CustomerProfile }
  | { ok: false; status: number; error: string }
> {
  await ensureCustomerAndOrderSchema(db);

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { ok: false, status: 400, error: 'ساختار اطلاعات بازیابی رمز نامعتبر است.' };
  }

  const body = rawInput as Record<string, unknown>;
  const email = normalizeEmail(body.email);
  if (!email) {
    return { ok: false, status: 400, error: 'نشانی ایمیل نامعتبر است.' };
  }

  const passwordPolicy = validateCustomerPasswordPolicy(body.newPassword);
  if (passwordPolicy.ok === false) {
    return { ok: false, status: 400, error: passwordPolicy.error };
  }

  const existing = await db
    .prepare('SELECT id FROM customers WHERE email = ? LIMIT 1')
    .bind(email)
    .first<{ id: string }>();

  if (!existing) {
    return { ok: false, status: 404, error: 'حسابی با این ایمیل یافت نشد' };
  }

  const otpResult = await verifyAndConsumeCustomerOtp(db, email, body.code, ['reset_password', 'login']);
  if (otpResult.ok === false) {
    return otpResult;
  }

  const { hashHex, saltHex } = await hashCustomerPassword(passwordPolicy.password);
  const nowIso = new Date().toISOString();

  await db
    .prepare('UPDATE customers SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?')
    .bind(hashHex, saltHex, nowIso, existing.id)
    .run();

  // Revoke all previous sessions on password reset
  await db.prepare('DELETE FROM customer_sessions WHERE customer_id = ?').bind(existing.id).run();

  const updatedRow = await db
    .prepare(
      'SELECT id, email, full_name, phone, province, city, address, postal_code, password_hash, password_salt, created_at, updated_at FROM customers WHERE id = ? LIMIT 1'
    )
    .bind(existing.id)
    .first<CustomerRow>();

  if (!updatedRow) {
    return { ok: false, status: 500, error: 'خطا در بازیابی حساب کاربری.' };
  }

  const session = await createCustomerSession(db, updatedRow.id);

  return {
    ok: true,
    sessionToken: session.sessionToken,
    expiresAt: session.expiresAt,
    customer: mapCustomerRow(updatedRow),
  };
}

export async function changeCustomerPassword(
  db: D1DatabaseLike,
  customerId: string,
  rawInput: unknown,
  keepSessionToken?: string | null
): Promise<{ ok: true; customer: CustomerProfile } | { ok: false; status: number; error: string }> {
  await ensureCustomerAndOrderSchema(db);

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { ok: false, status: 400, error: 'ساختار اطلاعات تغییر رمز عبور نامعتبر است.' };
  }

  const body = rawInput as Record<string, unknown>;
  const passwordPolicy = validateCustomerPasswordPolicy(body.newPassword);
  if (passwordPolicy.ok === false) {
    return { ok: false, status: 400, error: passwordPolicy.error };
  }

  const customerRow = await db
    .prepare(
      'SELECT id, email, full_name, phone, province, city, address, postal_code, password_hash, password_salt, created_at, updated_at FROM customers WHERE id = ? LIMIT 1'
    )
    .bind(customerId)
    .first<CustomerRow>();

  if (!customerRow) {
    return { ok: false, status: 404, error: 'حساب کاربری یافت نشد.' };
  }

  if (customerRow.password_hash && customerRow.password_salt) {
    if (typeof body.currentPassword !== 'string' || !body.currentPassword) {
      return { ok: false, status: 401, error: 'رمز عبور فعلی را وارد کنید.' };
    }
    const valid = await verifyCustomerPassword(
      body.currentPassword,
      customerRow.password_salt,
      customerRow.password_hash
    );
    if (!valid) {
      return { ok: false, status: 401, error: 'رمز عبور فعلی نادرست است.' };
    }
  }

  const { hashHex, saltHex } = await hashCustomerPassword(passwordPolicy.password);
  const nowIso = new Date().toISOString();

  await db
    .prepare('UPDATE customers SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?')
    .bind(hashHex, saltHex, nowIso, customerRow.id)
    .run();

  if (keepSessionToken) {
    const keepHash = await sha256Hex(keepSessionToken);
    await db
      .prepare('DELETE FROM customer_sessions WHERE customer_id = ? AND token_hash != ?')
      .bind(customerRow.id, keepHash)
      .run();
  } else {
    await db.prepare('DELETE FROM customer_sessions WHERE customer_id = ?').bind(customerRow.id).run();
  }

  const updatedRow = await db
    .prepare(
      'SELECT id, email, full_name, phone, province, city, address, postal_code, password_hash, password_salt, created_at, updated_at FROM customers WHERE id = ? LIMIT 1'
    )
    .bind(customerRow.id)
    .first<CustomerRow>();

  if (!updatedRow) {
    return { ok: false, status: 500, error: 'خطا در بازیابی حساب کاربری.' };
  }

  return { ok: true, customer: mapCustomerRow(updatedRow) };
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
      `SELECT c.id, c.email, c.full_name, c.phone, c.province, c.city, c.address, c.postal_code, c.password_hash, c.password_salt, c.created_at, c.updated_at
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
      'SELECT id, email, full_name, phone, province, city, address, postal_code, password_hash, password_salt, created_at, updated_at FROM customers WHERE id = ? LIMIT 1'
    )
    .bind(customerId)
    .first<CustomerRow>();

  if (!updated) {
    return { ok: false, status: 404, error: 'حساب کاربری یافت نشد.' };
  }

  return { ok: true, customer: mapCustomerRow(updated) };
}

interface ValidatedAddressInput {
  title: string;
  recipient_name: string;
  recipient_phone: string;
  province: string;
  city: string;
  address: string;
  postal_code: string;
  is_default: boolean;
}

function validateAddressInput(
  body: Record<string, unknown>,
  existing?: CustomerAddressRow
): { ok: true; data: ValidatedAddressInput } | { ok: false; error: string } {
  const rawTitle = body.title !== undefined ? body.title : existing?.title ?? '';
  const title = typeof rawTitle === 'string' ? rawTitle.trim().slice(0, 60) : '';

  const rawRecipientName =
    body.recipient_name !== undefined
      ? body.recipient_name
      : body.recipientName !== undefined
        ? body.recipientName
        : existing?.recipient_name;
  const recipientName = typeof rawRecipientName === 'string' ? rawRecipientName.trim().slice(0, 100) : '';
  if (recipientName.length < 2) {
    return { ok: false, error: 'نام و نام خانوادگی گیرنده باید حداقل ۲ کاراکتر باشد.' };
  }

  const rawPhone =
    body.recipient_phone !== undefined
      ? body.recipient_phone
      : body.recipientPhone !== undefined
        ? body.recipientPhone
        : existing?.recipient_phone;
  const recipientPhone = normalizeIranMobile(rawPhone);
  if (!recipientPhone) {
    return { ok: false, error: 'شماره موبایل معتبر ایرانی (مانند 09123456789) وارد کنید.' };
  }

  const rawProvince = body.province !== undefined ? body.province : existing?.province;
  const province = typeof rawProvince === 'string' ? rawProvince.trim().slice(0, 60) : '';
  if (province.length < 2) {
    return { ok: false, error: 'نام استان را وارد کنید.' };
  }

  const rawCity = body.city !== undefined ? body.city : existing?.city;
  const city = typeof rawCity === 'string' ? rawCity.trim().slice(0, 60) : '';
  if (city.length < 2) {
    return { ok: false, error: 'نام شهر را وارد کنید.' };
  }

  const rawAddress = body.address !== undefined ? body.address : existing?.address;
  const address = typeof rawAddress === 'string' ? rawAddress.trim().slice(0, 400) : '';
  if (address.length < 8) {
    return { ok: false, error: 'نشانی دقیق پستی (حداقل ۸ کاراکتر) را وارد کنید.' };
  }

  const rawPostal =
    body.postal_code !== undefined
      ? body.postal_code
      : body.postalCode !== undefined
        ? body.postalCode
        : existing?.postal_code;
  const postalCode = normalizePostalCode(rawPostal);
  if (!postalCode) {
    return { ok: false, error: 'کد پستی باید دقیقاً ۱۰ رقم بدون خط تیره باشد.' };
  }

  const rawIsDefault =
    body.is_default !== undefined
      ? body.is_default
      : body.isDefault !== undefined
        ? body.isDefault
        : existing
          ? Number(existing.is_default) === 1
          : false;
  const isDefault = rawIsDefault === true || rawIsDefault === 1 || rawIsDefault === '1';

  return {
    ok: true,
    data: {
      title,
      recipient_name: recipientName,
      recipient_phone: recipientPhone,
      province,
      city,
      address,
      postal_code: postalCode,
      is_default: isDefault,
    },
  };
}

export async function listCustomerAddresses(
  db: D1DatabaseLike,
  customerId: string
): Promise<CustomerAddress[]> {
  await ensureCustomerAndOrderSchema(db);
  const res = await db
    .prepare(
      `SELECT id, customer_id, title, recipient_name, recipient_phone, province, city, address, postal_code, is_default, created_at, updated_at
       FROM customer_addresses
       WHERE customer_id = ?
       ORDER BY is_default DESC, updated_at DESC, created_at DESC`
    )
    .bind(customerId)
    .all<CustomerAddressRow>();

  return res.results.map(mapAddressRow);
}

export async function createCustomerAddress(
  db: D1DatabaseLike,
  customerId: string,
  rawInput: unknown
): Promise<{ ok: true; item: CustomerAddress } | { ok: false; status: number; error: string }> {
  await ensureCustomerAndOrderSchema(db);

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { ok: false, status: 400, error: 'ساختار اطلاعات آدرس نامعتبر است.' };
  }

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM customer_addresses WHERE customer_id = ?')
    .bind(customerId)
    .first<{ cnt: number }>();
  const currentCount = Number(countRow?.cnt ?? 0);
  if (currentCount >= MAX_ADDRESSES_PER_CUSTOMER) {
    return { ok: false, status: 400, error: 'حداکثر ۲۰ آدرس می‌توانید در دفترچه ذخیره کنید.' };
  }

  const validated = validateAddressInput(rawInput as Record<string, unknown>);
  if (validated.ok === false) {
    return { ok: false, status: 400, error: validated.error };
  }

  const shouldBeDefault = currentCount === 0 || validated.data.is_default;
  const nowIso = new Date().toISOString();

  if (shouldBeDefault) {
    await db
      .prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?')
      .bind(customerId)
      .run();
  }

  const id = generateRandomId('addr');
  await db
    .prepare(
      `INSERT INTO customer_addresses (
        id, customer_id, title, recipient_name, recipient_phone, province, city, address, postal_code, is_default, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      customerId,
      validated.data.title,
      validated.data.recipient_name,
      validated.data.recipient_phone,
      validated.data.province,
      validated.data.city,
      validated.data.address,
      validated.data.postal_code,
      shouldBeDefault ? 1 : 0,
      nowIso,
      nowIso
    )
    .run();

  const saved = await db
    .prepare(
      'SELECT id, customer_id, title, recipient_name, recipient_phone, province, city, address, postal_code, is_default, created_at, updated_at FROM customer_addresses WHERE id = ? LIMIT 1'
    )
    .bind(id)
    .first<CustomerAddressRow>();

  if (!saved) {
    return { ok: false, status: 500, error: 'خطا در ذخیره آدرس.' };
  }

  return { ok: true, item: mapAddressRow(saved) };
}

export async function updateCustomerAddress(
  db: D1DatabaseLike,
  customerId: string,
  addressId: string,
  rawInput: unknown
): Promise<{ ok: true; item: CustomerAddress } | { ok: false; status: number; error: string }> {
  await ensureCustomerAndOrderSchema(db);

  const cleanId = addressId.trim();
  if (!cleanId) {
    return { ok: false, status: 400, error: 'شناسه آدرس نامعتبر است.' };
  }

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { ok: false, status: 400, error: 'ساختار اطلاعات آدرس نامعتبر است.' };
  }

  const existing = await db
    .prepare(
      'SELECT id, customer_id, title, recipient_name, recipient_phone, province, city, address, postal_code, is_default, created_at, updated_at FROM customer_addresses WHERE id = ? AND customer_id = ? LIMIT 1'
    )
    .bind(cleanId, customerId)
    .first<CustomerAddressRow>();

  if (!existing) {
    return { ok: false, status: 404, error: 'آدرس مورد نظر یافت نشد.' };
  }

  const validated = validateAddressInput(rawInput as Record<string, unknown>, existing);
  if (validated.ok === false) {
    return { ok: false, status: 400, error: validated.error };
  }

  const nowIso = new Date().toISOString();

  if (validated.data.is_default) {
    await db
      .prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ? AND id != ?')
      .bind(customerId, cleanId)
      .run();
  }

  await db
    .prepare(
      `UPDATE customer_addresses
       SET title = ?, recipient_name = ?, recipient_phone = ?, province = ?, city = ?, address = ?, postal_code = ?, is_default = ?, updated_at = ?
       WHERE id = ? AND customer_id = ?`
    )
    .bind(
      validated.data.title,
      validated.data.recipient_name,
      validated.data.recipient_phone,
      validated.data.province,
      validated.data.city,
      validated.data.address,
      validated.data.postal_code,
      validated.data.is_default ? 1 : 0,
      nowIso,
      cleanId,
      customerId
    )
    .run();

  const updated = await db
    .prepare(
      'SELECT id, customer_id, title, recipient_name, recipient_phone, province, city, address, postal_code, is_default, created_at, updated_at FROM customer_addresses WHERE id = ? AND customer_id = ? LIMIT 1'
    )
    .bind(cleanId, customerId)
    .first<CustomerAddressRow>();

  if (!updated) {
    return { ok: false, status: 500, error: 'خطا در بازیابی آدرس بروزرسانی‌شده.' };
  }

  return { ok: true, item: mapAddressRow(updated) };
}

export async function deleteCustomerAddress(
  db: D1DatabaseLike,
  customerId: string,
  addressId: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await ensureCustomerAndOrderSchema(db);

  const cleanId = addressId.trim();
  if (!cleanId) {
    return { ok: false, status: 400, error: 'شناسه آدرس نامعتبر است.' };
  }

  const existing = await db
    .prepare('SELECT id, is_default FROM customer_addresses WHERE id = ? AND customer_id = ? LIMIT 1')
    .bind(cleanId, customerId)
    .first<{ id: string; is_default: number }>();

  if (!existing) {
    return { ok: false, status: 404, error: 'آدرس مورد نظر یافت نشد.' };
  }

  await db
    .prepare('DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?')
    .bind(cleanId, customerId)
    .run();

  if (Number(existing.is_default) === 1) {
    const nextDefault = await db
      .prepare(
        'SELECT id FROM customer_addresses WHERE customer_id = ? ORDER BY updated_at DESC, created_at DESC LIMIT 1'
      )
      .bind(customerId)
      .first<{ id: string }>();

    if (nextDefault) {
      await db
        .prepare('UPDATE customer_addresses SET is_default = 1, updated_at = ? WHERE id = ? AND customer_id = ?')
        .bind(new Date().toISOString(), nextDefault.id, customerId)
        .run();
    }
  }

  return { ok: true };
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
