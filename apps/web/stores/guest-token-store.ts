/**
 * Guest token store (AGENTS.md §5.5).
 *
 * Centralizes guest token management to avoid race conditions between
 * components. The token is issued once by the server and persisted in
 * localStorage.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const GUEST_TOKEN_KEY = 'mh_guest_token';

interface GuestTokenState {
  token: string | null;
  isLoading: boolean;
  issueToken: () => Promise<string>;
  getToken: () => string | null;
  clearToken: () => void;
  setToken: (token: string | null) => void;
}

export const useGuestTokenStore = create<GuestTokenState>()(
  persist(
    (set, get) => ({
      token: null,
      isLoading: false,

      issueToken: async () => {
        // Dynamic import to avoid circular dependency
        const { cartApi } = await import('@/lib/api/cart');
        const { guestToken } = await cartApi.issueGuestToken();
        set({ token: guestToken });
        return guestToken;
      },

      getToken: () => get().token,

      clearToken: () => {
        set({ token: null });
      },

      setToken: (token: string | null) => {
        set({ token });
      },
    }),
    {
      name: GUEST_TOKEN_KEY,
      partialize: (state) => ({ token: state.token }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          // Token restored from localStorage
        }
      },
    },
  ),
);