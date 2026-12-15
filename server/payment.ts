import type { ServerEnvConfig } from './db-types';

export type PaymentProvider = 'zarinpal' | 'mock';

export interface InitiatePaymentInput {
  amountToman: number;
  orderCode: string;
  description: string;
  callbackUrl: string;
  email?: string;
  mobile?: string;
}

export interface InitiatePaymentResult {
  ok: true;
  provider: PaymentProvider;
  authority: string;
  paymentUrl: string;
}

export interface PaymentFailureResult {
  ok: false;
  error: string;
  code?: number;
}

export interface VerifyPaymentInput {
  authority: string;
  amountToman: number;
}

export interface VerifyPaymentSuccess {
  ok: true;
  refId: string;
  code: number;
}

export function isZarinpalConfigured(env: ServerEnvConfig): boolean {
  return Boolean(env.ZARINPAL_MERCHANT_ID && env.ZARINPAL_MERCHANT_ID.trim().length > 0);
}

export function isZarinpalSandbox(env: ServerEnvConfig): boolean {
  return env.ZARINPAL_SANDBOX?.trim().toLowerCase() === 'true';
}

export function getZarinpalBaseUrl(sandbox: boolean): string {
  return sandbox ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com';
}

function generateMockAuthority(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `MOCK-${hex}`;
}

export async function requestPaymentGateway(
  env: ServerEnvConfig,
  input: InitiatePaymentInput,
  fetchImpl: typeof fetch = fetch
): Promise<InitiatePaymentResult | PaymentFailureResult> {
  const merchantId = env.ZARINPAL_MERCHANT_ID?.trim();
  if (!merchantId) {
    const authority = generateMockAuthority();
    const paymentUrl = `/payment/mock?orderCode=${encodeURIComponent(input.orderCode)}&authority=${encodeURIComponent(authority)}`;
    return {
      ok: true,
      provider: 'mock',
      authority,
      paymentUrl,
    };
  }

  const sandbox = isZarinpalSandbox(env);
  const baseUrl = getZarinpalBaseUrl(sandbox);

  const metadata: Record<string, string> = {};
  if (input.email) metadata.email = input.email;
  if (input.mobile) metadata.mobile = input.mobile;

  try {
    const res = await fetchImpl(`${baseUrl}/pg/v4/payment/request.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        merchant_id: merchantId,
        amount: Math.round(input.amountToman),
        currency: 'IRT',
        callback_url: input.callbackUrl,
        description: input.description,
        metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
      }),
    });

    const payload = (await res.json().catch(() => null)) as {
      data?: { code?: number; authority?: string; message?: string };
      errors?: { code?: number; message?: string } | unknown[];
    } | null;

    const code = payload?.data?.code;
    const authority = payload?.data?.authority;

    if (!res.ok || code !== 100 || typeof authority !== 'string' || !authority.trim()) {
      const errorMsg =
        payload?.data?.message ||
        (!Array.isArray(payload?.errors) ? payload?.errors?.message : undefined) ||
        'درگاه پرداخت زرین‌پال در دسترس نیست. لطفاً دقایقی دیگر تلاش کنید.';
      return {
        ok: false,
        error: String(errorMsg),
        code: typeof code === 'number' ? code : undefined,
      };
    }

    return {
      ok: true,
      provider: 'zarinpal',
      authority: authority.trim(),
      paymentUrl: `${baseUrl}/pg/StartPay/${encodeURIComponent(authority.trim())}`,
    };
  } catch {
    return {
      ok: false,
      error: 'برقراری ارتباط با درگاه پرداخت زرین‌پال ناموفق بود.',
    };
  }
}

export async function verifyZarinpalPayment(
  env: ServerEnvConfig,
  input: VerifyPaymentInput,
  fetchImpl: typeof fetch = fetch
): Promise<VerifyPaymentSuccess | PaymentFailureResult> {
  const merchantId = env.ZARINPAL_MERCHANT_ID?.trim();
  if (!merchantId) {
    return { ok: false, error: 'مرچنت زرین‌پال تنظیم نشده است.' };
  }

  const sandbox = isZarinpalSandbox(env);
  const baseUrl = getZarinpalBaseUrl(sandbox);

  try {
    const res = await fetchImpl(`${baseUrl}/pg/v4/payment/verify.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        merchant_id: merchantId,
        amount: Math.round(input.amountToman),
        authority: input.authority,
      }),
    });

    const payload = (await res.json().catch(() => null)) as {
      data?: { code?: number; ref_id?: number | string; message?: string };
      errors?: { code?: number; message?: string } | unknown[];
    } | null;

    const code = payload?.data?.code;
    if (!res.ok || (code !== 100 && code !== 101)) {
      const errorMsg =
        payload?.data?.message ||
        (!Array.isArray(payload?.errors) ? payload?.errors?.message : undefined) ||
        'تایید تراکنش از سمت زرین‌پال انجام نشد.';
      return {
        ok: false,
        error: String(errorMsg),
        code: typeof code === 'number' ? code : undefined,
      };
    }

    const refId =
      payload?.data?.ref_id !== undefined && payload?.data?.ref_id !== null
        ? String(payload.data.ref_id)
        : '';

    return {
      ok: true,
      refId,
      code,
    };
  } catch {
    return {
      ok: false,
      error: 'خطا در برقراری ارتباط با سرور تایید زرین‌پال.',
    };
  }
}
