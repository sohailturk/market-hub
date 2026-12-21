import { createHash, randomBytes } from 'node:crypto';
import { OPAQUE_TOKEN_BYTES } from './identity.constants';

/**
 * Generates an opaque token with >= 256 bits of CSPRNG entropy (AUTH-3).
 * The raw value only ever exists in the cookie or emailed link.
 */
export function generateOpaqueToken(): string {
  return randomBytes(OPAQUE_TOKEN_BYTES).toString('base64url');
}

/**
 * AUTH-3: unsalted SHA-256 hex digest for refresh and single-use tokens.
 * Only this digest is persisted; raw tokens are never stored or logged.
 */
export function hashOpaqueToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}
