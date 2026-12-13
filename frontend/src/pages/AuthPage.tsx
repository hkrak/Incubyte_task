import { type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, Navigate } from "react-router-dom";
import { Ticket } from "lucide-react";
import { request } from "../api";
import { Field, FormError, fieldErrors } from "../components";
import { useSession } from "../session";
import type { User } from "../types";

/** Login and registration views sharing a clean, centered card layout. */
export default function AuthPage({ register = false }: { register?: boolean }) {
  const { user, signIn } = useSession();

  const authMutation = useMutation({
    mutationFn: async (fields: {
      name: string;
      email: string;
      password: string;
    }) => {
      if (register) {
        await request<User>("/auth/register", null, {
          method: "POST",
          body: JSON.stringify(fields),
        });
      }
      await signIn(fields.email, fields.password);
    },
  });

  if (user) return <Navigate to="/" replace />;

  const errors = fieldErrors(authMutation.error);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    authMutation.mutate({
      name: String(data.get("name") ?? "").trim(),
      email: String(data.get("email") ?? "").trim(),
      password: String(data.get("password") ?? ""),
    });
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-gradient-to-br from-stone-100 via-emerald-50/40 to-stone-100 p-5">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-lg">
        <div className="mb-6 flex items-center gap-2.5 text-emerald-900">
          <Ticket size={28} />
          <span className="text-xl font-bold tracking-tight">EventPulse</span>
        </div>
        <h1 className="text-2xl font-bold text-slate-900">
          {register ? "Create your account" : "Log in to your account"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {register
            ? "Sign up to discover upcoming events and book tickets."
            : "Access upcoming events, your bookings, and seat reservations."}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
          {register && (
            <Field
              label="Full name"
              name="name"
              required
              maxLength={100}
              autoComplete="name"
              error={errors.name}
            />
          )}
          <Field
            label="Email"
            name="email"
            type="email"
            required
            autoComplete="email"
            error={errors.email}
          />
          <Field
            label="Password"
            name="password"
            type="password"
            required
            minLength={register ? 10 : 1}
            autoComplete={register ? "new-password" : "current-password"}
            error={errors.password}
          />
          {register && (
            <p className="text-xs text-slate-500">
              Use at least 10 characters for your password.
            </p>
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

        <p className="mt-6 text-center text-sm text-slate-600">
          {register ? (
            <>
              Already have an account?{" "}
              <Link
                className="font-semibold text-emerald-800 hover:underline"
                to="/login"
              >
                Log in
              </Link>
            </>
          ) : (
            <>
              New here?{" "}
              <Link
                className="font-semibold text-emerald-800 hover:underline"
                to="/register"
              >
                Create an account
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
