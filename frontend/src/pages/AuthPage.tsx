import { useEffect, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, Navigate } from "react-router-dom";
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  QrCode,
  ShieldCheck,
  Ticket,
  User as UserIcon,
} from "lucide-react";
import { request } from "../api";
import { BrandMark, FormError, fieldErrors } from "../components";
import { useSession } from "../session";
import type { OtpSendResponse, OtpVerifyResponse, User } from "../types";

const EXPRESS_PERKS = [
  {
    icon: QrCode,
    title: "Instant QR E-Tickets",
    desc: "Downloadable & offline-cached passes generated immediately on booking.",
  },
  {
    icon: ShieldCheck,
    title: "Verified Email & Mobile",
    desc: "Dual 6-digit OTP verification keeps your e-tickets and seat holds safe.",
  },
  {
    icon: CheckCircle2,
    title: "2-Min Seat Lock & Easy Cancel",
    desc: "Exclusive checkout lock timer and free pre-event cancellation.",
  },
];

interface OtpChannelState {
  sent: boolean;
  sandboxOtp: string;
  code: string;
  verifiedToken: string | null;
  verifiedTarget: string | null;
  cooldown: number;
  error: string;
}

const initialOtpState = (): OtpChannelState => ({
  sent: false,
  sandboxOtp: "",
  code: "",
  verifiedToken: null,
  verifiedTarget: null,
  cooldown: 0,
  error: "",
});

/** Material Design 3 login and OTP-verified registration page. */
export default function AuthPage({ register = false }: { register?: boolean }) {
  const { user, isRestoring, signIn } = useSession();
  const [showPassword, setShowPassword] = useState(false);
  const [accountRole, setAccountRole] = useState<"attendee" | "owner">(
    "attendee",
  );

  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [emailOtp, setEmailOtp] = useState<OtpChannelState>(initialOtpState);
  const [phoneOtp, setPhoneOtp] = useState<OtpChannelState>(initialOtpState);
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    if (emailOtp.cooldown <= 0 && phoneOtp.cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setEmailOtp((prev) =>
        prev.cooldown > 0 ? { ...prev, cooldown: prev.cooldown - 1 } : prev,
      );
      setPhoneOtp((prev) =>
        prev.cooldown > 0 ? { ...prev, cooldown: prev.cooldown - 1 } : prev,
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [emailOtp.cooldown, phoneOtp.cooldown]);

  const sendOtpMutation = useMutation({
    mutationFn: ({
      channel,
      target,
    }: {
      channel: "email" | "phone";
      target: string;
    }) =>
      request<OtpSendResponse>("/auth/otp/send", null, {
        method: "POST",
        body: JSON.stringify({ channel, target }),
      }),
    onSuccess: (res) => {
      const update = (prev: OtpChannelState): OtpChannelState => ({
        ...prev,
        sent: true,
        sandboxOtp: res.sandbox_otp,
        verifiedToken: null,
        verifiedTarget: null,
        cooldown: 30,
        error: "",
      });
      if (res.channel === "email") {
        setEmailOtp(update);
      } else {
        setPhoneOtp(update);
      }
    },
    onError: (err, vars) => {
      const msg = err instanceof Error ? err.message : "Unable to send OTP.";
      if (vars.channel === "email") {
        setEmailOtp((prev) => ({ ...prev, error: msg }));
      } else {
        setPhoneOtp((prev) => ({ ...prev, error: msg }));
      }
    },
  });

  const verifyOtpMutation = useMutation({
    mutationFn: ({
      channel,
      target,
      code,
    }: {
      channel: "email" | "phone";
      target: string;
      code: string;
    }) =>
      request<OtpVerifyResponse>("/auth/otp/verify", null, {
        method: "POST",
        body: JSON.stringify({ channel, target, code }),
      }),
    onSuccess: (res) => {
      const update = (prev: OtpChannelState): OtpChannelState => ({
        ...prev,
        verifiedToken: res.verification_token,
        verifiedTarget: res.target,
        error: "",
      });
      if (res.channel === "email") {
        setEmailOtp(update);
      } else {
        setPhoneOtp(update);
      }
      setLocalError("");
    },
    onError: (err, vars) => {
      const msg = err instanceof Error ? err.message : "Invalid OTP code.";
      if (vars.channel === "email") {
        setEmailOtp((prev) => ({ ...prev, error: msg }));
      } else {
        setPhoneOtp((prev) => ({ ...prev, error: msg }));
      }
    },
  });

  const authMutation = useMutation({
    mutationFn: async (fields: {
      name: string;
      email: string;
      password: string;
      phone_number?: string;
      email_verification_token?: string;
      phone_verification_token?: string;
      organization_name?: string;
    }) => {
      if (register) {
        const endpoint =
          accountRole === "owner" ? "/auth/register-owner" : "/auth/register";
        await request<User>(endpoint, null, {
          method: "POST",
          body: JSON.stringify(fields),
        });
      }
      await signIn(fields.email, fields.password);
    },
  });

  if (isRestoring) {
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
  if (user) {
    return (
      <Navigate to={user.is_owner && !user.is_admin ? "/owner" : "/"} replace />
    );
  }

  const errors = fieldErrors(authMutation.error);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLocalError("");
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const submittedEmail = String(data.get("email") ?? email).trim();
    const password = String(data.get("password") ?? "");

    if (register) {
      if (!emailOtp.verifiedToken || !phoneOtp.verifiedToken) {
        setLocalError(
          "Please verify both your email and mobile number via OTP before creating your account.",
        );
        return;
      }
      const orgName = String(data.get("organization_name") ?? "").trim();
      authMutation.mutate({
        name,
        email: emailOtp.verifiedTarget ?? submittedEmail,
        password,
        phone_number: phoneOtp.verifiedTarget ?? phone.trim(),
        email_verification_token: emailOtp.verifiedToken,
        phone_verification_token: phoneOtp.verifiedToken,
        ...(accountRole === "owner" ? { organization_name: orgName } : {}),
      });
      return;
    }

    authMutation.mutate({
      name,
      email: submittedEmail,
      password,
    });
  }

  return (
    <div className="grid min-h-dvh w-full bg-[#F8FAFC] lg:grid-cols-12">
      {/* Left Material 3 Expressive Ocean Midnight Showcase */}
      <aside className="hidden flex-col justify-center bg-gradient-to-br from-[#0F172A] via-[#1E3A8A] to-[#0F766E] p-10 text-white lg:col-span-5 lg:flex xl:col-span-6 xl:p-16">
        <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
          <BrandMark light />

          <div className="rounded-[28px] bg-white/10 p-6 shadow-sm ring-1 ring-white/15 backdrop-blur-sm">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#99F6E4]/20 px-3 py-1 text-[11px] font-semibold tracking-wider text-[#99F6E4] uppercase ring-1 ring-[#99F6E4]/30">
              <Ticket size={12} aria-hidden="true" />
              EventPulse Tickets
            </span>
            <h2 className="mt-4 text-2xl leading-snug font-bold tracking-tight text-white xl:text-3xl">
              {register
                ? "Join EventPulse today."
                : "Welcome back to EventPulse."}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-200">
              Discover concerts, summits, theatre &amp; sports arenas with
              custom seat maps and instant QR passes.
            </p>
          </div>

          <ul className="flex flex-col gap-3">
            {EXPRESS_PERKS.map(({ icon: Icon, title, desc }) => (
              <li
                key={title}
                className="flex items-start gap-3.5 rounded-2xl bg-white/8 p-4 ring-1 ring-white/12"
              >
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#DBEAFE] text-[#1E3A8A]">
                  <Icon size={17} aria-hidden="true" />
                </span>
                <div>
                  <div className="text-sm font-semibold text-white">
                    {title}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-200/90">
                    {desc}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      {/* Right Material 3 Elevated Card */}
      <div className="flex min-h-dvh items-center justify-center p-5 sm:p-10 lg:col-span-7 xl:col-span-6">
        <div className="w-full max-w-lg rounded-[28px] border border-[#E2E8F0] bg-white p-7 shadow-xl shadow-slate-900/5 sm:p-9">
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <BrandMark />
          </div>

          {/* M3 Segmented Switcher */}
          <div className="inline-flex overflow-hidden rounded-full border border-[#CBD5E1] bg-[#F8FAFC] text-xs font-semibold">
            <Link
              to="/login"
              className={`px-5 py-2 transition ${
                !register
                  ? "bg-[#DBEAFE] text-[#1E3A8A]"
                  : "text-[#475569] hover:bg-slate-100"
              }`}
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className={`border-l border-[#CBD5E1] px-5 py-2 transition ${
                register
                  ? "bg-[#DBEAFE] text-[#1E3A8A]"
                  : "text-[#475569] hover:bg-slate-100"
              }`}
            >
              Register
            </Link>
          </div>

          <h1 className="mt-5 text-3xl font-bold tracking-tight text-[#0F172A]">
            {register ? "Create your account" : "Log in to your account"}
          </h1>
          <p className="mt-1.5 text-sm text-[#475569]">
            {register
              ? accountRole === "owner"
                ? "Register as an Event Owner to publish and manage your own events."
                : "Verify your email and mobile number via OTP to book e-tickets."
              : "Access upcoming events, your seat reservations, and QR e-tickets."}
          </p>

          {register && (
            <div
              role="group"
              aria-label="Account type"
              className="mt-4 grid grid-cols-2 overflow-hidden rounded-full border border-[#CBD5E1] bg-[#F8FAFC] text-xs font-semibold"
            >
              <button
                type="button"
                onClick={() => setAccountRole("attendee")}
                className={`cursor-pointer px-3 py-2.5 transition ${
                  accountRole === "attendee"
                    ? "bg-[#2563EB] text-white"
                    : "text-[#475569] hover:bg-slate-100"
                }`}
              >
                Attendee (Book Tickets)
              </button>
              <button
                type="button"
                onClick={() => setAccountRole("owner")}
                className={`cursor-pointer border-l border-[#CBD5E1] px-3 py-2.5 transition ${
                  accountRole === "owner"
                    ? "bg-[#2563EB] text-white"
                    : "text-[#475569] hover:bg-slate-100"
                }`}
              >
                Event Owner (Host Events)
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
            {register && accountRole === "owner" && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="auth-org">Organization / Host name</label>
                <div className="relative">
                  <Building2
                    size={16}
                    className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[#64748B]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-org"
                    name="organization_name"
                    required
                    minLength={2}
                    maxLength={160}
                    placeholder="e.g. Riverfront Productions"
                    className="pl-10"
                  />
                </div>
                {errors.organization_name && (
                  <span className="text-xs font-medium text-[#B3261E]">
                    {errors.organization_name}
                  </span>
                )}
              </div>
            )}

            {register && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="auth-name">Full name</label>
                <div className="relative">
                  <UserIcon
                    size={16}
                    className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[#64748B]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-name"
                    name="name"
                    required
                    maxLength={100}
                    autoComplete="name"
                    placeholder="Your full name"
                    className="pl-10"
                  />
                </div>
                {errors.name && (
                  <span className="text-xs font-medium text-[#B3261E]">
                    {errors.name}
                  </span>
                )}
              </div>
            )}

            {/* Email + Inline OTP */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-email">Email</label>
                {register && emailOtp.verifiedToken && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900">
                    <CheckCircle2 size={12} aria-hidden="true" />
                    Email Verified
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Mail
                    size={16}
                    className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[#64748B]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (register) setEmailOtp(initialOtpState());
                    }}
                    placeholder="you@example.com"
                    className="pl-10"
                  />
                </div>
                {register && !emailOtp.verifiedToken && (
                  <button
                    type="button"
                    disabled={
                      !email.trim() ||
                      emailOtp.cooldown > 0 ||
                      sendOtpMutation.isPending
                    }
                    onClick={() =>
                      sendOtpMutation.mutate({
                        channel: "email",
                        target: email.trim(),
                      })
                    }
                    className="btn-tonal shrink-0 px-4 text-xs"
                  >
                    {emailOtp.cooldown > 0
                      ? `Resend (${emailOtp.cooldown}s)`
                      : emailOtp.sent
                        ? "Resend OTP"
                        : "Send Email OTP"}
                  </button>
                )}
              </div>
              {errors.email && (
                <span className="text-xs font-medium text-[#B3261E]">
                  {errors.email}
                </span>
              )}

              {register && emailOtp.sent && !emailOtp.verifiedToken && (
                <div className="rounded-2xl border border-[#E2E8F0] bg-[#F1F5F9] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#1E3A8A]">
                    <span>Enter the 6-digit OTP sent to your email</span>
                    {emailOtp.sandboxOtp && (
                      <button
                        type="button"
                        onClick={() =>
                          setEmailOtp((prev) => ({
                            ...prev,
                            code: prev.sandboxOtp,
                          }))
                        }
                        className="cursor-pointer rounded-full bg-[#DBEAFE] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#1E3A8A]"
                      >
                        Demo OTP: {emailOtp.sandboxOtp}
                      </button>
                    )}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <div className="flex-1">
                      <label htmlFor="email-otp-code" className="sr-only">
                        Email OTP
                      </label>
                      <input
                        id="email-otp-code"
                        value={emailOtp.code}
                        onChange={(e) =>
                          setEmailOtp((prev) => ({
                            ...prev,
                            code: e.target.value.replace(/\D/g, "").slice(0, 6),
                            error: "",
                          }))
                        }
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="6-digit Email OTP"
                        className="font-mono tracking-widest"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={
                        emailOtp.code.length !== 6 ||
                        verifyOtpMutation.isPending
                      }
                      onClick={() =>
                        verifyOtpMutation.mutate({
                          channel: "email",
                          target: email.trim(),
                          code: emailOtp.code,
                        })
                      }
                      className="btn-primary px-4 text-xs"
                    >
                      Verify Email
                    </button>
                  </div>
                </div>
              )}
              {register && emailOtp.error && (
                <span
                  role="alert"
                  className="text-xs font-medium text-[#B3261E]"
                >
                  {emailOtp.error}
                </span>
              )}
            </div>

            {/* Mobile + Inline OTP */}
            {register && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="auth-phone">Mobile number</label>
                  {phoneOtp.verifiedToken && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900">
                      <CheckCircle2 size={12} aria-hidden="true" />
                      Mobile Verified
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Phone
                      size={16}
                      className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[#64748B]"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-phone"
                      name="phone_number"
                      type="tel"
                      required
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        setPhoneOtp(initialOtpState());
                      }}
                      placeholder="9876543210 or +919876543210"
                      className="pl-10"
                    />
                  </div>
                  {!phoneOtp.verifiedToken && (
                    <button
                      type="button"
                      disabled={
                        !phone.trim() ||
                        phoneOtp.cooldown > 0 ||
                        sendOtpMutation.isPending
                      }
                      onClick={() =>
                        sendOtpMutation.mutate({
                          channel: "phone",
                          target: phone.trim(),
                        })
                      }
                      className="btn-tonal shrink-0 px-4 text-xs"
                    >
                      {phoneOtp.cooldown > 0
                        ? `Resend (${phoneOtp.cooldown}s)`
                        : phoneOtp.sent
                          ? "Resend OTP"
                          : "Send Mobile OTP"}
                    </button>
                  )}
                </div>
                {errors.phone_number && (
                  <span className="text-xs font-medium text-[#B3261E]">
                    {errors.phone_number}
                  </span>
                )}

                {phoneOtp.sent && !phoneOtp.verifiedToken && (
                  <div className="rounded-2xl border border-[#E2E8F0] bg-[#F1F5F9] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#1E3A8A]">
                      <span>Enter the 6-digit OTP sent to your mobile</span>
                      {phoneOtp.sandboxOtp && (
                        <button
                          type="button"
                          onClick={() =>
                            setPhoneOtp((prev) => ({
                              ...prev,
                              code: prev.sandboxOtp,
                            }))
                          }
                          className="cursor-pointer rounded-full bg-[#DBEAFE] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#1E3A8A]"
                        >
                          Demo OTP: {phoneOtp.sandboxOtp}
                        </button>
                      )}
                    </div>
                    <div className="mt-2 flex gap-2">
                      <div className="flex-1">
                        <label htmlFor="phone-otp-code" className="sr-only">
                          Mobile OTP
                        </label>
                        <input
                          id="phone-otp-code"
                          value={phoneOtp.code}
                          onChange={(e) =>
                            setPhoneOtp((prev) => ({
                              ...prev,
                              code: e.target.value
                                .replace(/\D/g, "")
                                .slice(0, 6),
                              error: "",
                            }))
                          }
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="6-digit Mobile OTP"
                          className="font-mono tracking-widest"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={
                          phoneOtp.code.length !== 6 ||
                          verifyOtpMutation.isPending
                        }
                        onClick={() =>
                          verifyOtpMutation.mutate({
                            channel: "phone",
                            target: phone.trim(),
                            code: phoneOtp.code,
                          })
                        }
                        className="btn-primary px-4 text-xs"
                      >
                        Verify Mobile
                      </button>
                    </div>
                  </div>
                )}
                {phoneOtp.error && (
                  <span
                    role="alert"
                    className="text-xs font-medium text-[#B3261E]"
                  >
                    {phoneOtp.error}
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="auth-password">Password</label>
              <div className="relative">
                <Lock
                  size={16}
                  className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={register ? 10 : 1}
                  autoComplete={register ? "new-password" : "current-password"}
                  placeholder="Enter password"
                  className="pr-10 pl-10"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-[#64748B] hover:text-[#2563EB]"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {errors.password && (
                <span className="text-xs font-medium text-[#DC2626]">
                  {errors.password}
                </span>
              )}
            </div>

            {register && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F1F5F9] px-4 py-2.5 text-xs">
                <span className="text-[#475569]">Password: 10+ characters</span>
                <div className="flex items-center gap-3 font-semibold">
                  <span
                    className={
                      emailOtp.verifiedToken
                        ? "text-emerald-700"
                        : "text-[#64748B]"
                    }
                  >
                    {emailOtp.verifiedToken ? "✓ Email" : "• Email"}
                  </span>
                  <span
                    className={
                      phoneOtp.verifiedToken
                        ? "text-emerald-700"
                        : "text-[#64748B]"
                    }
                  >
                    {phoneOtp.verifiedToken ? "✓ Mobile" : "• Mobile"}
                  </span>
                </div>
              </div>
            )}

            {localError && (
              <div
                role="alert"
                className="rounded-2xl border border-[#FECACA] bg-[#FEE2E2] px-4 py-3 text-sm font-medium text-[#991B1B]"
              >
                {localError}
              </div>
            )}
            <FormError error={authMutation.error} />

            <button
              className="btn-primary mt-1 w-full"
              disabled={authMutation.isPending}
            >
              {authMutation.isPending
                ? register
                  ? "Creating account…"
                  : "Logging in…"
                : register
                  ? "Create account"
                  : "Log in"}
            </button>
          </form>

          <p className="mt-6 border-t border-[#E2E8F0] pt-5 text-center text-sm text-[#475569]">
            {register ? (
              <>
                Already have an account?{" "}
                <Link
                  className="font-semibold text-[#2563EB] hover:underline"
                  to="/login"
                >
                  Log in
                </Link>
              </>
            ) : (
              <>
                Don&apos;t have an account?{" "}
                <Link
                  className="font-semibold text-[#2563EB] hover:underline"
                  to="/register"
                >
                  Create an account
                </Link>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
