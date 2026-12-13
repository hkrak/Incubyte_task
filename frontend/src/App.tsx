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
import {
  CalendarCheck,
  Compass,
  LogOut,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
} from "lucide-react";
import { ApiError } from "./api";
import { BrandMark } from "./components";
import { SessionProvider, useSession } from "./session";
import AuthPage from "./pages/AuthPage";
import EventsPage from "./pages/EventsPage";
import BookingsPage from "./pages/BookingsPage";
import AdminPage from "./pages/AdminPage";
import CheckoutPage from "./pages/CheckoutPage";
import PaymentPage from "./pages/PaymentPage";
import "./styles.css";

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 rounded-full px-4 py-2 text-sm transition ${
    isActive
      ? "bg-[#DBEAFE] font-semibold text-[#1E3A8A]"
      : "font-medium text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]"
  }`;

function SessionLoadingScreen() {
  return (
    <div className="flex min-h-dvh w-full flex-col items-center justify-center gap-4 bg-[#F8FAFC] p-6">
      <BrandMark />
      <p
        role="status"
        className="rounded-full bg-[#DBEAFE] px-5 py-2 text-sm font-semibold text-[#1E3A8A]"
      >
        Restoring your session…
      </p>
    </div>
  );
}

function Shell() {
  const { user, isRestoring, signOut } = useSession();
  if (isRestoring) return <SessionLoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;

  const initial = (user.name?.trim()[0] ?? "U").toUpperCase();

  return (
    <div className="flex min-h-dvh flex-col bg-[#F8FAFC]">
      {/* Material 3 Top App Bar */}
      <header className="sticky top-0 z-30 w-full border-b border-[#E2E8F0] bg-white/90 backdrop-blur-md">
        <div className="flex w-full flex-wrap items-center justify-between gap-4 px-4 py-2.5 sm:px-6 lg:px-10">
          <Link to="/" className="py-1">
            <BrandMark />
          </Link>

          <nav
            aria-label="Main navigation"
            className="flex flex-wrap items-center gap-1.5 sm:gap-2"
          >
            <NavLink to="/" end className={navLinkClass}>
              <Compass size={16} aria-hidden="true" />
              <span>Events</span>
            </NavLink>
            <NavLink to="/bookings" className={navLinkClass}>
              <CalendarCheck size={16} aria-hidden="true" />
              <span>My Bookings</span>
            </NavLink>
            {user.is_owner && !user.is_admin && (
              <NavLink to="/owner" className={navLinkClass}>
                <SlidersHorizontal size={16} aria-hidden="true" />
                <span>Host Events</span>
              </NavLink>
            )}
            {user.is_admin && (
              <NavLink to="/admin" className={navLinkClass}>
                <SlidersHorizontal size={16} aria-hidden="true" />
                <span>Manage events</span>
              </NavLink>
            )}
          </nav>

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-[#F1F5F9] py-1 pr-3 pl-1">
              <span className="inline-flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-[#0D9488] text-xs font-semibold text-white">
                {initial}
              </span>
              <span className="hidden text-xs font-semibold text-[#0F172A] sm:inline">
                {user.name}
              </span>
              {user.is_owner && !user.is_admin && (
                <span className="hidden items-center gap-1 rounded-full bg-[#CCFBF1] px-2.5 py-0.5 text-[10px] font-semibold text-[#115E59] md:inline-flex">
                  Owner
                </span>
              )}
              {user.is_admin && (
                <span className="hidden items-center gap-1 rounded-full bg-[#FFEDD5] px-2.5 py-0.5 text-[10px] font-semibold text-[#9A3412] md:inline-flex">
                  <ShieldCheck size={11} aria-hidden="true" />
                  Admin
                </span>
              )}
            </div>
            <button
              type="button"
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-[#E2E8F0] bg-white text-[#475569] transition hover:border-[#FECACA] hover:bg-[#FEE2E2] hover:text-[#991B1B]"
              aria-label="Log out"
              title="Log out"
              onClick={signOut}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      <main className="w-full flex-1">
        <Outlet />
      </main>

      {/* Material 3 Surface Container High Footer */}
      <footer className="mt-12 w-full border-t border-[#E2E8F0] bg-white text-[#475569]">
        <div className="w-full px-4 py-8 sm:px-6 lg:px-10">
          <div className="flex flex-col justify-between gap-6 border-b border-[#E2E8F0] pb-6 md:flex-row md:items-center">
            <div>
              <BrandMark />
              <p className="mt-2 text-xs text-[#475569]">
                Live seat reservations, QR e-tickets &amp; real-time event
                hosting.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DBEAFE] px-3.5 py-1.5 font-semibold text-[#1E3A8A]">
                <Ticket size={13} aria-hidden="true" />
                2-Min Seat Lock
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#CCFBF1] px-3.5 py-1.5 font-semibold text-[#115E59]">
                Instant E-Ticket QR
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F1F5F9] px-3.5 py-1.5 font-medium text-[#475569] ring-1 ring-[#E2E8F0]">
                INR Pricing · Local Timezone
              </span>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
            <span>
              EventPulse · Prices in INR · Times shown in your local timezone
            </span>
            <span>Real-time seat lock &amp; pre-event cancellation</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

function AdminRoute() {
  const { user } = useSession();
  return user?.is_admin ? (
    <AdminPage mode="admin" />
  ) : (
    <Navigate to="/" replace />
  );
}

function OwnerRoute() {
  const { user } = useSession();
  return user?.is_owner || user?.is_admin ? (
    <AdminPage mode="owner" />
  ) : (
    <Navigate to="/" replace />
  );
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
            <Route
              path="/events/:eventId/checkout"
              element={<CheckoutPage />}
            />
            <Route path="/events/:eventId/payment" element={<PaymentPage />} />
            <Route path="/bookings" element={<BookingsPage />} />
            <Route path="/owner" element={<OwnerRoute />} />
            <Route path="/admin" element={<AdminRoute />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </SessionProvider>
    </QueryClientProvider>
  );
}
