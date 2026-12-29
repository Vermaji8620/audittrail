import type { ApiError, ApiItem, ApiList } from "@/types";
import { invalidateQueryCache } from "./queryCache";
let csrfToken: string | null = null;
export function setCsrfToken(value: string | null) { csrfToken = value; }

export const API_DATA_CHANGED_EVENT = "audittrail:api-data-changed";

export class HttpError extends Error implements ApiError {
  status: number; code: string; fields?: Record<string, string>;
  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message); this.status = status; this.code = code; this.fields = fields;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let latencyScale = 1;
/** Test hook: the end-to-end suite sets this to 0 to run quickly. */
export function setLatencyScale(n: number) { latencyScale = n; }
if (typeof window !== "undefined") {
  try { if (window.localStorage.getItem("audittrail.latency") === "0") latencyScale = 0; } catch { /* ignore */ }
}

/**
 * Simulates one HTTP round trip. `handler` runs as the server would; thrown HttpErrors become rejected ApiErrors.
 * Replace each call site's handler with fetch(`${API_BASE}${path}`) to move to the real backend.
 */
export async function request<T>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, handler: () => T): Promise<T> {
  const base = method === "GET" ? 90 + Math.random() * 160 : 180 + Math.random() * 260;
  await sleep(base * latencyScale);
  try {
    return structuredCloneSafe(handler());
  } catch (e) {
    if (e instanceof HttpError) throw { status: e.status, code: e.code, message: e.message, fields: e.fields } satisfies ApiError;
    throw { status: 500, code: "internal_error", message: e instanceof Error ? e.message : "Unexpected error" } satisfies ApiError;
  }
}

function structuredCloneSafe<T>(v: T): T {
  // Responses are copies, like JSON over the wire, so callers can't mutate the store directly.
  return v === undefined ? v : JSON.parse(JSON.stringify(v));
}

export function list<T>(items: T[], page = 1, pageSize = items.length || 1): ApiList<T> {
  const start = (page - 1) * pageSize;
  return { data: items.slice(start, start + pageSize), meta: { total: items.length, page, pageSize } };
}
export function item<T>(data: T): ApiItem<T> { return { data }; }

export function isApiError(e: unknown): e is ApiError {
  return typeof e === "object" && e !== null && "status" in e && "message" in e;
}
export function errorMessage(e: unknown) { return isApiError(e) ? e.message : "Something went wrong. Try again."; }

export async function httpRequest<T>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
  if (!baseUrl) throw { status: 503, code: "api_unconfigured", message: "The API URL is not configured." } satisfies ApiError;
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(!["GET", "HEAD"].includes(method) && csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
      },
      credentials: "include",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw { status: 0, code: "network_error", message: "The API could not be reached." } satisfies ApiError;
  }
  const payload = await response.json().catch(() => null) as (ApiError & T) | null;
  if (!response.ok) throw payload && typeof payload === "object" && "message" in payload
    ? payload
    : { status: response.status, code: "request_failed", message: "The API request failed." } satisfies ApiError;
  if (method !== "GET" && !path.endsWith("/preview")) {
    invalidateQueryCache();
    if (typeof window !== "undefined") window.dispatchEvent(new Event(API_DATA_CHANGED_EVENT));
  }
  return payload as T;
}
