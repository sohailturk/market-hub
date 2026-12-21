/**
 * Auth API methods.
 *
 * Request bodies are validated against the shared zod schemas from
 * `@markethub/contracts` before being sent; the server always re-parses.
 * (AGENTS.md §5.3, §6)
 */
import {
  apiRequest,
  errorMessage,
  redirectToLogin,
} from './client';
export { apiRequest, errorMessage, redirectToLogin };
import type {
  RegisterInput,
  LoginInput,
  VerifyEmailInput,
  VerifyEmailRequestInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  AuthUser,
  AuthSession,
} from '@markethub/contracts';

export interface AuthResult {
  user: AuthUser;
}

export const authApi = {
  register(input: RegisterInput): Promise<AuthResult> {
    return apiRequest('/auth/register', { method: 'POST', body: input });
  },

  login(input: LoginInput): Promise<AuthResult> {
    return apiRequest('/auth/login', { method: 'POST', body: input });
  },

  logout(): Promise<void> {
    return apiRequest('/auth/logout', { method: 'POST' }).then(() => undefined);
  },

  me(): Promise<AuthResult> {
    return apiRequest('/auth/me', {
      method: 'GET',
      refreshOn401: true,
    });
  },

  requestEmailVerification(
    input: VerifyEmailRequestInput,
  ): Promise<{ accepted: true }> {
    return apiRequest('/auth/verify-email/request', {
      method: 'POST',
      body: input,
    });
  },

  verifyEmail(input: VerifyEmailInput): Promise<{ verified: true }> {
    return apiRequest('/auth/verify-email', {
      method: 'POST',
      body: input,
    });
  },

  forgotPassword(input: ForgotPasswordInput): Promise<{ accepted: true }> {
    return apiRequest('/auth/password/forgot', {
      method: 'POST',
      body: input,
    });
  },

  resetPassword(
    input: ResetPasswordInput,
  ): Promise<{ reset: true }> {
    return apiRequest('/auth/password/reset', {
      method: 'POST',
      body: input,
    });
  },
};

/** Session-aware wrapper for `me()`: redirects to login on 401. */
export async function getSession(): Promise<AuthSession | null> {
  try {
    const result = await authApi.me();
    return { user: result.user } as AuthSession;
  } catch (err) {
    if (errorMessage(err)) {
      // A 401 that couldn't be refreshed — redirect to login.
      if (
        err instanceof Error &&
        'status' in err &&
        (err as { status?: number }).status === 401
      ) {
        redirectToLogin();
      }
    }
    return null;
  }
}
