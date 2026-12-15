import { handleApiRequest } from '../server/api';
import type { D1DatabaseLike, ServerEnvConfig } from '../server/db-types';
import {
  handleSeoRequest,
  isAdminRoutePath,
  isPrivateNoIndexPath,
  isSeoManagedPath,
} from '../server/seo';

type D1Database = D1DatabaseLike;
interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env extends ServerEnvConfig {
  DB: D1Database;
  ASSETS: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const serverEnv: ServerEnvConfig = {
      ADMIN_SYNC_TOKEN: env.ADMIN_SYNC_TOKEN,
      SOURCE_CATALOG_URL: env.SOURCE_CATALOG_URL,
      SOURCE_CATALOG_TOKEN: env.SOURCE_CATALOG_TOKEN,
      APP_ENV: env.APP_ENV || 'production',
      MEDIA_BASE_URL: env.MEDIA_BASE_URL,
      PUBLIC_SITE_URL: env.PUBLIC_SITE_URL,
      ALLOW_SEARCH_INDEXING: env.ALLOW_SEARCH_INDEXING,
      ZARINPAL_MERCHANT_ID: env.ZARINPAL_MERCHANT_ID,
      ZARINPAL_SANDBOX: env.ZARINPAL_SANDBOX,
      RESEND_API_KEY: env.RESEND_API_KEY,
      BREVO_API_KEY: env.BREVO_API_KEY,
      EMAIL_FROM: env.EMAIL_FROM,
    };

    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env.DB as unknown as D1DatabaseLike, serverEnv);
    }

    if (isSeoManagedPath(url.pathname)) {
      const seoResponse = await handleSeoRequest({
        request,
        db: env.DB as unknown as D1DatabaseLike,
        env: serverEnv,
        getTemplateHtml: async () => {
          const assetRes = (await env.ASSETS.fetch(
            new Request(new URL('/index.html', request.url)) as unknown as Parameters<
              Fetcher['fetch']
            >[0]
          )) as unknown as Response;
          if (!assetRes.ok) {
            throw new Error(`Failed to fetch /index.html from ASSETS (${assetRes.status})`);
          }
          return assetRes.text();
        },
      });
      if (seoResponse) {
        return seoResponse;
      }
    }

    if (isAdminRoutePath(url.pathname) || isPrivateNoIndexPath(url.pathname)) {
      const assetRes = (await env.ASSETS.fetch(
        request as unknown as Parameters<Fetcher['fetch']>[0]
      )) as unknown as Response;
      const headers = new Headers(assetRes.headers);
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(request.method.toUpperCase() === 'HEAD' ? null : assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }

    // All other paths (static assets, etc.) are served directly via ASSETS.
    return env.ASSETS.fetch(
      request as unknown as Parameters<Fetcher['fetch']>[0]
    ) as unknown as Promise<Response>;
  },
};
