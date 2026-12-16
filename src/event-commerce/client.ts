import { fetchAuthSession } from 'aws-amplify/auth';
import { CommerceError } from './types';
import type { CommerceRequest } from './types';
import '../publicAuth';

export const EVENTS_API = import.meta.env.VITE_EVENTS_API_URL || import.meta.env.VITE_API_URL || 'https://566n5qz7te.execute-api.us-east-2.amazonaws.com';
export function commerceClient(organizationId: string): CommerceRequest {
  return async <T,>(path: string, body?: unknown): Promise<T> => {
    const publicOffers = body === undefined && (/^\/events\/[^/]+\/offers(?:\?|$)/.test(path) || /^\/event-caravans\/invitations\/[A-Za-z0-9_-]{43}(?:\?|$)/.test(path));
    let token: string | undefined;
    try { const session = await fetchAuthSession(); token = session.tokens?.idToken?.toString(); } catch { /* Public offers do not require a buyer session. */ }
    if (!token && !publicOffers) throw new CommerceError('Entre com sua conta para continuar.', 401);
    const separator = path.includes('?') ? '&' : '?';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(`${EVENTS_API}${path}${separator}organization_id=${encodeURIComponent(organizationId)}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), 'x-organization-id': organizationId },
        body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok) throw new CommerceError(result.message || 'Não foi possível concluir. Tente novamente.', response.status, result.code || result.error);
      return (result.data ?? result) as T;
    } finally { clearTimeout(timeout); }
  };
}
