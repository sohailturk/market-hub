/**
 * Identity constants fixed by ADR-0004 (approved 2026-12-16) unless noted.
 * Token lifetimes are deliberately constants, not environment-tunable:
 * AUTH-1 fixed access 10 minutes, refresh 7 days, absolute session 30 days.
 */
export const ACCESS_TOKEN_TTL_SECONDS = 10 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;
export const ABSOLUTE_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

/**
 * Single-use email token lifetimes. The sources require "an expiry" but do
 * not name durations; these are implementation choices recorded in the
 * M2 report.
 */
export const VERIFY_EMAIL_TOKEN_TTL_SECONDS = 24 * 60 * 60;
export const RESET_PASSWORD_TOKEN_TTL_SECONDS = 60 * 60;

export const ACCESS_COOKIE = 'mh_access';
export const REFRESH_COOKIE = 'mh_refresh';

/** 32 CSPRNG bytes = 256 bits of entropy (AUTH-3). */
export const OPAQUE_TOKEN_BYTES = 32;

/**
 * Rate limits (implementation choices; the sources require rate limiting
 * but do not fix numbers). Durations are seconds.
 */
export const RATE_LIMITS = {
  loginFailuresPerAccount: { points: 5, duration: 15 * 60 },
  loginFailuresPerIp: { points: 30, duration: 15 * 60 },
  verifyEmailRequestsPerAccount: { points: 5, duration: 15 * 60 },
  verifyEmailRequestsPerIp: { points: 20, duration: 15 * 60 },
  passwordResetRequestsPerAccount: { points: 5, duration: 15 * 60 },
  passwordResetRequestsPerIp: { points: 20, duration: 15 * 60 },
} as const;
