import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { request } from "./api";
import type { User } from "./types";

interface SessionContextValue {
  token: string | null;
  user: User | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/** Stores JWT and user profile in React memory and resets query cache on auth changes. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const queryClient = useQueryClient();

  function signOut() {
    setToken(null);
    setUser(null);
    queryClient.clear();
  }

  useEffect(() => {
    window.addEventListener("session-expired", signOut);
    return () => window.removeEventListener("session-expired", signOut);
  });

  async function signIn(email: string, password: string) {
    const auth = await request<{ access_token: string }>("/auth/login", null, {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    const profile = await request<User>("/auth/me", auth.access_token);
    queryClient.clear();
    setToken(auth.access_token);
    setUser(profile);
  }

  return (
    <SessionContext.Provider value={{ token, user, signIn, signOut }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
