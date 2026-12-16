/**
 * Injection tokens for the health module's infrastructure clients.
 *
 * Declared in their own file (not in health.module.ts) so the indicator
 * classes can import them without a circular import between the module
 * and its providers.
 */
export const PG_POOL = Symbol('PG_POOL');
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');
