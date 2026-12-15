export interface D1Meta {
  changes?: number;
  last_row_id?: number;
  duration?: number;
}

export interface D1ResultLike<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1Meta;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>;
  all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = Record<string, unknown>>(
    statements: D1PreparedStatementLike[]
  ): Promise<D1ResultLike<T>[]>;
}

export interface ServerEnvConfig {
  ADMIN_SYNC_TOKEN?: string;
  SOURCE_CATALOG_URL?: string;
  SOURCE_CATALOG_TOKEN?: string;
  APP_ENV?: string;
  MEDIA_BASE_URL?: string;
  PUBLIC_SITE_URL?: string;
  ALLOW_SEARCH_INDEXING?: string;
  ZARINPAL_MERCHANT_ID?: string;
  ZARINPAL_SANDBOX?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  EMAIL_FROM?: string;
}
