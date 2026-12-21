import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';

const DEV_ACCESS_SECRET = 'markethub-dev-only-access-secret-do-not-use-in-production';
const DEV_PAYMENT_WEBHOOK_SECRET =
  'markethub-dev-only-webhook-secret-do-not-use-in-production';
const DEV_APP_ORIGIN = 'http://localhost:18080';

export const AppConfigSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.string().url().optional(),
    MIGRATE_DATABASE_URL: z.string().url().optional(),
    REDIS_URL: z.string().url().optional(),

    /** Approved application origin used by the Origin check (ADR-0004, ADR-0010). */
    APP_ORIGIN: z
      .string()
      .url()
      .transform((value) => value.replace(/\/+$/, ''))
      .default(DEV_APP_ORIGIN),

    /** Access JWT HMAC secret. Override in production; lifetime is fixed at 10 min. */
    ACCESS_TOKEN_SECRET: z.string().min(32).default(DEV_ACCESS_SECRET),

    /** Refresh JWT HMAC secret. Override in production. */
    REFRESH_TOKEN_SECRET: z.string().min(32).default(DEV_ACCESS_SECRET),

    /** Fake payment provider webhook HMAC secret (M8). Override in production. */
    PAYMENT_WEBHOOK_SECRET: z
      .string()
      .min(32)
      .default(DEV_PAYMENT_WEBHOOK_SECRET),

    /** Payment provider identifier stored on Payment rows (ADR-0008). */
    PAYMENT_PROVIDER: z.string().min(1).max(50).default('FAKE'),

    /** MailPort (SMTP) destination. Defaults target local Mailpit. */
    MAIL_HOST: z.string().min(1).default('localhost'),
    MAIL_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    MAIL_FROM: z.string().min(3).default('MarketHub <no-reply@markethub.local>'),

    /** Storage (SeaweedFS S3-compatible) endpoint used by the StoragePort. */
    S3_ENDPOINT: z.string().url().default('http://localhost:8888'),
    S3_REGION: z.string().min(1).max(32).default('us-east-1'),
    S3_BUCKET: z.string().min(1).max(100).default('markethub'),
    S3_ACCESS_KEY: z.string().min(1).default('minioadmin'),
    S3_SECRET_KEY: z.string().min(1).default('minioadmin'),
    /** SeaweedFS requires path-style addressing. */
    S3_FORCE_PATH_STYLE: z
      .union([z.boolean(), z.enum(['true', 'false', '1', '0', 'yes', 'no'])])
      .transform((v) => (typeof v === 'boolean' ? v : ['true', '1', 'yes'].includes(v)))
      .default(true),
    /** Optional public base URL for direct object access. */
    S3_PUBLIC_URL: z.string().url().optional(),

    /** M13 observability: OpenTelemetry tracing is opt-in so local/test
     * runs stay dependency-free; production sets OTEL_ENABLED=true. */
    OTEL_ENABLED: z
      .union([z.boolean(), z.enum(['true', 'false', '1', '0', 'yes', 'no'])])
      .transform((v) => (typeof v === 'boolean' ? v : ['true', '1', 'yes'].includes(v)))
      .default(false),
    /** OTLP/HTTP collector base URL (traces are POSTed to `<url>/v1/traces`). */
    OTEL_EXPORTER_OTLP_ENDPOINT: z
      .string()
      .url()
      .transform((value) => value.replace(/\/+$/, ''))
      .default('http://localhost:4318'),
    /** Optional service-name override; each process defaults to its own name. */
    OTEL_SERVICE_NAME: z.string().min(1).max(100).optional(),
    /** Worker-only Prometheus scrape port (the worker has no HTTP API). */
    METRICS_PORT: z.coerce.number().int().min(1).max(65535).default(9464),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === 'production') {
      const required: [string, string | undefined, string][] = [
        ['DATABASE_URL', value.DATABASE_URL, 'DATABASE_URL must be set in production'],
        ['REDIS_URL', value.REDIS_URL, 'REDIS_URL must be set in production'],
      ];
      for (const [path, v, message] of required) {
        if (!v || v.trim().length === 0) ctx.addIssue({ code: 'custom', path: [path], message });
      }
      const secretChecks: [string, string, string][] = [
        ['ACCESS_TOKEN_SECRET', value.ACCESS_TOKEN_SECRET, DEV_ACCESS_SECRET],
        ['PAYMENT_WEBHOOK_SECRET', value.PAYMENT_WEBHOOK_SECRET, DEV_PAYMENT_WEBHOOK_SECRET],
        ['REFRESH_TOKEN_SECRET', value.REFRESH_TOKEN_SECRET, DEV_ACCESS_SECRET],
        ['S3_SECRET_KEY', value.S3_SECRET_KEY, 'minioadmin'],
        ['S3_ACCESS_KEY', value.S3_ACCESS_KEY, 'minioadmin'],
      ];
      for (const [path, v, devDefault] of secretChecks) {
        if (v === devDefault) {
          ctx.addIssue({ code: 'custom', path: [path], message: `${path} must be set in production` });
        }
      }
      // Also reject default APP_ORIGIN in production
      if (value.APP_ORIGIN === DEV_APP_ORIGIN) {
        ctx.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'APP_ORIGIN must be set to a non-default value in production' });
      }
    }
  });

export type AppConfig = z.infer<typeof AppConfigSchema>;

/**
 * Load the nearest `.env` walking up from the working directory.
 * Existing process environment variables win (shell/CI/Docker overrides).
 * No-op when no `.env` exists, e.g. inside production containers.
 */
export function loadEnvFile(startDir: string = process.cwd()): void {
  let dir = resolve(startDir);
  for (;;) {
    const file = join(dir, '.env');
    if (existsSync(file)) {
      process.loadEnvFile(file);
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = AppConfigSchema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(lines.join('\n'));
  }
  return result.data;
}
