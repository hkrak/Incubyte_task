import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, request } from "./api";
import type { User } from "./types";

const TOKEN_STORAGE_KEY = "eventpulse.auth.token";

function readStoredToken(): string | null {
  try {
    return typeof window.localStorage?.getItem === "function"
      ? window.localStorage.getItem(TOKEN_STORAGE_KEY)
      : null;
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (typeof window.localStorage?.setItem !== "function") return;
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted browser contexts.
  }
}

interface SessionContextValue {
  token: string | null;
  user: User | null;
  isRestoring: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/** Persists JWT in localStorage, restores the profile on reload, and clears cache on auth changes. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [user, setUser] = useState<User | null>(null);
  const [isRestoring, setIsRestoring] = useState<boolean>(
    () => readStoredToken() !== null,
  );
  const queryClient = useQueryClient();

  const signOut = useCallback(() => {
    writeStoredToken(null);
    setToken(null);
    setUser(null);
    setIsRestoring(false);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    window.addEventListener("session-expired", signOut);
    return () => window.removeEventListener("session-expired", signOut);
  }, [signOut]);

  useEffect(() => {
    if (!token || user) {
      setIsRestoring(false);
      return;
    }

    const controller = new AbortController();
    setIsRestoring(true);

    request<User>("/auth/me", token, { signal: controller.signal })
      .then((profile) => {
        if (controller.signal.aborted) return;
        setUser(profile);
        setIsRestoring(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          signOut();
          return;
        }
        writeStoredToken(null);
        setToken(null);
        setUser(null);
        setIsRestoring(false);
      });

    return () => controller.abort();
  }, [token, user, signOut]);

  async function signIn(email: string, password: string) {
    const auth = await request<{ access_token: string }>("/auth/login", null, {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    const profile = await request<User>("/auth/me", auth.access_token);
    queryClient.clear();
    writeStoredToken(auth.access_token);
    setToken(auth.access_token);
    setUser(profile);
    setIsRestoring(false);
  }

  return (
    <SessionContext.Provider
      value={{ token, user, isRestoring, signIn, signOut }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
