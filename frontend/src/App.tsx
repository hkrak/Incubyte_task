import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
} from "react-router-dom";
import { LogOut, Ticket } from "lucide-react";
import { ApiError } from "./api";
import { SessionProvider, useSession } from "./session";
import AuthPage from "./pages/AuthPage";
import EventsPage from "./pages/EventsPage";
import BookingsPage from "./pages/BookingsPage";
import AdminPage from "./pages/AdminPage";
import "./styles.css";

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `border-b-2 py-4 text-sm font-medium transition ${
    isActive
      ? "border-emerald-800 font-semibold text-emerald-900"
      : "border-transparent text-slate-600 hover:text-slate-900"
  }`;

function Shell() {
  const { user, signOut } = useSession();
  if (!user) return <Navigate to="/login" replace />;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5">
          <Link
            to="/"
            className="flex items-center gap-2 py-3 text-lg font-bold text-emerald-900"
          >
            <Ticket size={24} aria-hidden="true" />
            EventPulse
          </Link>
          <nav aria-label="Main navigation" className="flex items-center gap-6">
            <NavLink to="/" end className={navLinkClass}>
              Events
            </NavLink>
            <NavLink to="/bookings" className={navLinkClass}>
              My Bookings
            </NavLink>
            {user.is_admin && (
              <NavLink to="/admin" className={navLinkClass}>
                Manage events
              </NavLink>
            )}
          </nav>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm font-medium text-slate-700 sm:inline">
              {user.name}
            </span>
            <button
              type="button"
              className="inline-flex size-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              aria-label="Log out"
              onClick={signOut}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 bg-white py-5 text-center text-xs text-slate-500">
        EventPulse · Prices in INR · Times shown in your local timezone
      </footer>
    </div>
  );
}

function AdminRoute() {
  const { user } = useSession();
  return user?.is_admin ? <AdminPage /> : <Navigate to="/" replace />;
}

export default function App() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: (count, error) =>
              !(error instanceof ApiError && error.status < 500) && count < 1,
            staleTime: 10_000,
          },
          mutations: { retry: false },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <Routes>
          <Route path="/login" element={<AuthPage key="login" />} />
          <Route
            path="/register"
            element={<AuthPage register key="register" />}
          />
          <Route element={<Shell />}>
            <Route index element={<EventsPage />} />
            <Route path="/bookings" element={<BookingsPage />} />
            <Route path="/admin" element={<AdminRoute />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </SessionProvider>
    </QueryClientProvider>
  );
}
