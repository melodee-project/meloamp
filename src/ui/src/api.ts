/**
 * Compatibility transport and envelope utilities retained for existing consumers.
 *
 * MeloAmp speaks only the native Melodee API (`/api/v1/...`). Pages never
 * contact the server directly: requests go to the same-origin loopback relay,
 * which forwards them to the configured Melodee server. Credentials come from
 * the OAuth 2.0 Device Authorization Grant (`melodee/session.ts`); there is no
 * email/password sign-in, no refresh token and no API key anywhere in this app.
 *
 * Application screens call the typed client in `melodee/api.ts`. This module
 * keeps the shape compatibility consumers expect (envelope helpers, `apiRequest`) while
 * the transport and the credential are Melodee's.
 */

import axios, { AxiosError, AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';

import { RELAY_API_BASE } from './melodee/relay';
import { SESSION_CHANGED_EVENT, clearSession, getAccessToken } from './melodee/session';
import type { Meta } from './apiModels';

export interface ApiPayload<T> {
  data?: T;
}

/** A list payload plus its pagination metadata. */
export interface ApiPage<T> {
  items: T[];
  meta?: ApiMeta;
}

/** Broadcast when the credential changes (sign-in, sign-out, expiry). */
export const AUTH_CHANGED_EVENT = SESSION_CHANGED_EVENT;

export type ApiMeta = Meta;

/** Envelopes are nested at most this deep, so a hostile body cannot loop us. */
const MAX_ENVELOPE_DEPTH = 4;

export const api: AxiosInstance = axios.create({
  baseURL: RELAY_API_BASE,
  timeout: 30_000,
});

/** The current Melodee bearer credential, or null while signed out. */
export function getJwt(): string | null {
  return getAccessToken();
}

/**
 * Forget the credential.
 *
 * There is no way to install a credential by hand — it comes from the device
 * flow — so this only ever clears it, which is what a sign-out does.
 */
export function clearJwt(): void {
  clearSession();
}

api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/**
 * A 401 means the device credential is gone (revoked or expired): drop it so the
 * gate asks for a new sign-in instead of replaying a credential the server has
 * already refused.
 *
 * A 403 must **not** sign the user out. Melodee answers 403 when the credential
 * is valid but the account or the grant's scopes are not sufficient for that
 * endpoint (for example `/system/stats` for a device token). Clearing the session
 * there turns an ordinary "not permitted" into a sign-in loop, and the page that
 * made the call can report the denied request itself.
 */
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401 && getAccessToken()) clearSession();
    return Promise.reject(error);
  },
);

/** Type guard for the pagination metadata envelope. */
function isMeta(value: unknown): value is ApiMeta {
  return isRecord(value) && typeof value.totalCount === 'number';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Unwrap the API envelope (`{ data: payload }`, possibly nested) down to the
 * payload itself. Non-envelope values are returned unchanged, so call sites can
 * use a single helper regardless of endpoint shape.
 *
 * The native Melodee API answers with plain objects; this helper exists for the
 * pages that were written against the older envelope and stay correct either way.
 *
 * Prefer `unwrapApiPage` for list endpoints that also carry `meta`.
 */
export function unwrapApiResponse<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null;

  let current: unknown = value;
  for (let depth = 0; depth < MAX_ENVELOPE_DEPTH; depth += 1) {
    if (!isRecord(current) || !('data' in current) || current.data === undefined || current.data === null) {
      break;
    }
    current = current.data;
  }

  return current as T;
}

/**
 * Unwrap a list endpoint into `{ items, meta }`.
 *
 * Accepts `T[]`, `{ data: T[]; meta? }`, `{ items: T[]; meta? }` and nested
 * envelopes, so pages never need to guess the response shape. The native API
 * pages with `{ items, nextCursor }`, which lands on the `items` branch.
 */
export function unwrapApiPage<T>(value: unknown): ApiPage<T> {
  const unwrapped = unwrapApiResponse<unknown>(value);
  const meta = isRecord(value) && isMeta(value.meta) ? value.meta : undefined;

  if (Array.isArray(unwrapped)) return { items: unwrapped as T[], meta };
  if (isRecord(unwrapped)) {
    const items = unwrapped.items ?? unwrapped.data ?? unwrapped.results;
    if (Array.isArray(items)) {
      const nestedMeta = isRecord(unwrapped) && isMeta(unwrapped.meta) ? unwrapped.meta : meta;
      return { items: items as T[], meta: nestedMeta };
    }
  }
  return { items: [], meta };
}

/** Substitute `{name}` placeholders in a route template. */
export function buildEndpoint(path: string, params: Record<string, string | number | boolean> = {}) {
  return Object.entries(params).reduce((next, [name, value]) => {
    const token = encodeURIComponent(String(value));
    return next.replace(`{${name}}`, token);
  }, path);
}

export async function apiRequest<T = unknown>(path: string, options: AxiosRequestConfig = {}): Promise<AxiosResponse<T>> {
  return api.request<T>({ url: path, ...options });
}

/** Convenience GET that forwards an abort signal (see `useApiEffect`). */
export async function apiGet<T = unknown>(path: string, options: AxiosRequestConfig = {}): Promise<AxiosResponse<T>> {
  return api.get<T>(path, options);
}

export default api;
