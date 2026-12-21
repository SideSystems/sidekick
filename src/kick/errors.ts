import { t } from "@/i18n";

/** Mirrors `AppError` in src-tauri/src/error.rs, plus frontend-only kinds. */
export type KickErrorKind =
  | "network"
  | "unauthorized"
  | "rate_limited"
  | "http"
  | "invalid_response"
  | "invalid_request"
  | "not_configured"
  | "web_session_required"
  | "auth_cancelled"
  | "auth_timeout"
  | "auth_failed"
  | "storage"
  | "unknown";

const KNOWN_KINDS = new Set<string>([
  "network",
  "unauthorized",
  "rate_limited",
  "http",
  "invalid_response",
  "invalid_request",
  "not_configured",
  "web_session_required",
  "auth_cancelled",
  "auth_timeout",
  "auth_failed",
  "storage",
]);

export class KickError extends Error {
  readonly kind: KickErrorKind;
  readonly status: number | undefined;
  readonly retryAfterSecs: number | undefined;
  /** What Kick said about a refused request, when it said something readable. */
  readonly detail: string | undefined;

  constructor(kind: KickErrorKind, message: string, details: { status?: number; retryAfterSecs?: number; detail?: string } = {}) {
    super(message);
    this.name = "KickError";
    this.kind = kind;
    this.status = details.status;
    this.retryAfterSecs = details.retryAfterSecs;
    this.detail = details.detail;
  }

  /** Errors where retrying the same request may succeed. */
  get isTransient(): boolean {
    return this.kind === "network" || this.kind === "rate_limited" || (this.kind === "http" && (this.status ?? 0) >= 500);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Converts whatever `invoke` rejected with into a `KickError`. */
export function toKickError(error: unknown): KickError {
  if (error instanceof KickError) return error;
  if (isRecord(error) && typeof error.kind === "string" && KNOWN_KINDS.has(error.kind)) {
    const kind = error.kind as KickErrorKind;
    const message = typeof error.message === "string" ? error.message : kind.replace(/_/g, " ");
    return new KickError(kind, message, {
      status: typeof error.status === "number" ? error.status : undefined,
      retryAfterSecs: typeof error.retry_after_secs === "number" ? error.retry_after_secs : undefined,
      detail: typeof error.detail === "string" ? error.detail : undefined,
    });
  }
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : t("Unexpected error");
  return new KickError("unknown", message);
}

/** Human-readable explanation for UI surfaces. */
export function describeError(error: unknown): string {
  const e = toKickError(error);
  switch (e.kind) {
    case "network":
      return "Can't reach Kick. Check your connection — this retries automatically.";
    case "unauthorized":
      return t("Your Kick session ended. Sign in again.");
    case "rate_limited":
      return t("Kick is rate-limiting requests. Retrying shortly.");
    case "not_configured":
      return t("Connect your Kick app in Settings first.");
    case "web_session_required":
      return t("Sign in to kick.com in Settings to use your Kick follows.");
    case "invalid_response":
      return t("Kick returned data in an unexpected format.");
    case "auth_cancelled":
      return "Sign-in was cancelled.";
    case "auth_timeout":
      return "Sign-in timed out. Try again.";
    case "http":
      return e.detail
        ? t("Kick refused it: {detail}", { detail: e.detail })
        : t("Kick returned an error (HTTP {v1}).", { v1: e.status ?? "?" });
    default:
      return e.message;
  }
}
