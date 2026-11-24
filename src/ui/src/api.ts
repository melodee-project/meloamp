import axios, { AxiosRequestConfig, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { LoginRequest, LoginResponse, Meta } from './apiModels';
import { clearUser, readJsonFromStorage } from './storage';
import { getErrorStatus } from './utils/errors';
import { normalizeServerUrl } from './utils/serverUrl';

const envApiUrl = import.meta.env.VITE_API_URL ?? import.meta.env.REACT_APP_API_URL;
let API_BASE = normalizeServerUrl(localStorage.getItem('serverUrl') || envApiUrl || 'http://localhost:4000/api/v1');

const REFRESH_GRANT = 'meloamp.refreshGrant';
let sessionGeneration = 0;
let lastRotation: { previous: string | null; current: string } | null = null;
type RefreshResponse = AxiosResponse<Pick<LoginResponse, 'token' | 'refreshToken'>>;
let refreshInFlight: Promise<RefreshResponse> | null = null;
export const AUTH_CHANGED_EVENT = 'meloamp:auth-changed';

function notifyAuthChanged() {
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}

export interface ApiPayload<T> {
  data?: T;
}

/** Pagination metadata returned by the Melodee API envelope. */
export type ApiMeta = Meta;

/** A list payload plus its pagination metadata. */
export interface ApiPage<T> {
  items: T[];
  meta?: ApiMeta;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Maximum envelope depth we unwrap (guards against pathological responses). */
const MAX_ENVELOPE_DEPTH = 3;

function storeTokens(token: string, refreshToken?: string) {
  // Bind a rotating grant to the issuing server and the login in this window.
  if (refreshToken) {
    sessionStorage.setItem(REFRESH_GRANT, JSON.stringify({ server: API_BASE, access: token, refreshToken }));
  } else {
    sessionStorage.removeItem(REFRESH_GRANT);
  }
  localStorage.setItem('jwt', token);
  notifyAuthChanged();
}

export function setJwt(token: string, refreshToken?: string) {
  sessionGeneration++;
  lastRotation = null;
  refreshInFlight = null;
  storeTokens(token, refreshToken);
}

export function clearJwt() {
  sessionGeneration++;
  lastRotation = null;
  refreshInFlight = null;
  sessionStorage.removeItem(REFRESH_GRANT);
  localStorage.removeItem('jwt');
  clearUser();
  notifyAuthChanged();
}

export function getJwt(): string | null {
  return localStorage.getItem('jwt');
}

const api = axios.create({
  baseURL: API_BASE,
});

type SessionRequest = InternalAxiosRequestConfig & { sessionGeneration?: number; retried?: boolean };

api.interceptors.request.use((config: SessionRequest) => {
  const jwt = getJwt();
  if (jwt) config.headers.Authorization = `Bearer ${jwt}`;
  config.sessionGeneration = sessionGeneration;
  return config;
}, undefined, { synchronous: true });

const isAuthEndpoint = (url?: string): boolean => {
  if (!url) return false;
  return (
    url.includes('/auth/authenticate') ||
    url.includes('/auth/refresh') ||
    url.includes('/auth/password-reset') ||
    url.includes('/auth/revoke') ||
    url.includes('/auth/logout')
  );
};

export function refreshSession(): Promise<RefreshResponse> {
  if (refreshInFlight) return refreshInFlight;
  const generation = sessionGeneration;
  const access = getJwt();
  const grant = readJsonFromStorage(sessionStorage, REFRESH_GRANT);
  const refreshToken = isRecord(grant) && grant.server === API_BASE && grant.access === access
    && typeof grant.refreshToken === 'string' ? grant.refreshToken : undefined;
  const request = refreshToken
    ? api.post('/auth/refresh-token', { refreshToken })
    : api.post('/auth/refresh');

  refreshInFlight = request.then(response => {
    const tokens = unwrapApiResponse<Pick<LoginResponse, 'token' | 'refreshToken'>>(response.data);
    if (!tokens?.token || (refreshToken && !tokens.refreshToken)) throw new Error('Invalid session refresh response');
    if (generation === sessionGeneration && access === getJwt()) {
      lastRotation = { previous: access, current: tokens.token };
      storeTokens(tokens.token, tokens.refreshToken);
    }
    return response;
  }).catch((error: unknown) => {
    const status = getErrorStatus(error);
    if (generation === sessionGeneration && access === getJwt() && (status === 401 || status === 403)) clearJwt();
    throw error;
  }).finally(() => {
    if (generation === sessionGeneration) refreshInFlight = null;
  });
  return refreshInFlight;
}

api.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: unknown) => {
    const request = (error as { config?: SessionRequest })?.config;
    if (getErrorStatus(error) !== 401 || !request || request.retried || isAuthEndpoint(request.url)
        || request.sessionGeneration !== sessionGeneration || !getJwt()) throw error;

    // A late 401 from an old access token can use the renewal another request already completed.
    if (request.headers.Authorization === `Bearer ${getJwt()}`) {
      // The refresh request contains a credential in its body. Expose only the original error to callers.
      try {
        await refreshSession();
      } catch {
        throw error;
      }
    }
    // A different window may have signed in to another account while this request was pending.
    if (!lastRotation || request.sessionGeneration !== sessionGeneration || lastRotation.current !== getJwt()
        || request.headers.Authorization !== `Bearer ${lastRotation.previous}`) throw error;
    request.retried = true;
    return api.request(request);
  }
);

export function setApiBaseUrl(url: string) {
  if (API_BASE !== url) clearJwt();
  API_BASE = url;
  api.defaults.baseURL = url;
}

export function getApiBaseUrl(): string {
  return API_BASE;
}

/** Type guard for the pagination metadata envelope. */
function isMeta(value: unknown): value is ApiMeta {
  return isRecord(value) && typeof value.totalCount === 'number';
}

/**
 * Unwrap the API envelope (`{ data: payload }`, possibly nested) down to the
 * payload itself. Non-envelope values are returned unchanged, so call sites can
 * use a single helper regardless of endpoint shape.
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
 * envelopes, so pages never need to guess the response shape.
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

export async function authenticate({ email, password }: LoginRequest): Promise<AxiosResponse<LoginResponse>> {
  return api.post<LoginResponse>('/auth/authenticate', { email, password });
}

export async function requestPasswordReset(email: string) {
  return api.post('/auth/password-reset/request', { email });
}

export async function confirmPasswordReset(token: string, newPassword: string) {
  return api.post('/auth/password-reset/confirm', { token, newPassword });
}

export async function logoutAllDevices() {
  return api.post('/auth/logout');
}

export async function revokeSession() {
  return api.post('/auth/revoke', { reason: 'user_request' });
}

/** Additive native self-service profile (ADR-0178); no role/state fields. */
export interface UserProfile {
  publicApiId: string;
  username: string;
  email: string;
  description: string | null;
  timeZoneId: string;
  preferredLanguage: string | null;
  preferredTheme: string | null;
  isAdmin: boolean;
  isEditor: boolean;
  updatedAt: string;
}

export interface ProfilePatch {
  username?: string;
  email?: string;
  description?: string | null;
  timeZoneId?: string;
  preferredLanguage?: string | null;
  preferredTheme?: string | null;
}

export async function getProfile(signal?: AbortSignal): Promise<AxiosResponse<UserProfile>> {
  return api.get<UserProfile>('/user/me/profile', { signal });
}

export async function updateProfile(patch: ProfilePatch): Promise<AxiosResponse<UserProfile>> {
  return api.patch<UserProfile>('/user/me/profile', patch);
}

export async function uploadAvatar(file: File): Promise<AxiosResponse<{ message: string; updatedAt?: string }>> {
  return api.post<{ message: string; updatedAt?: string }>('/user/me/avatar', file, {
    headers: { 'Content-Type': file.type },
  });
}

export async function deleteAvatar(): Promise<AxiosResponse<{ message: string }>> {
  return api.delete<{ message: string }>('/user/me/avatar');
}

export default api;
