import type express from 'express';
import { createApiApp } from '../server/apiApp.ts';

const apiApp = createApiApp({ enableTickRelay: false });

export default function handler(req: express.Request, res: express.Response) {
  const parsed = new URL(req.url || '/', 'http://localhost');
  const rewrittenRoute = parsed.searchParams.get('__route');
  if (rewrittenRoute && rewrittenRoute.startsWith('/') && !rewrittenRoute.startsWith('//')) {
    parsed.searchParams.delete('__route');
    const remaining = parsed.searchParams.toString();
    req.url = remaining ? `${rewrittenRoute}?${remaining}` : rewrittenRoute;
  }
  return apiApp(req, res);
}
