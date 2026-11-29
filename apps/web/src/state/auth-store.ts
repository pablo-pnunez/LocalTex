import { create } from "zustand";
import type { AuthUser } from "@localtex/shared-types";

interface AuthState {
  user: AuthUser | null;
  status: "loading" | "authenticated" | "anonymous";
  setUser: (user: AuthUser | null) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  status: "loading",
  setUser: (user) => set({ user, status: user ? "authenticated" : "anonymous" })
}));
