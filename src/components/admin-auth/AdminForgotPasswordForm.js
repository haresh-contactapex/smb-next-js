"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import Icon from "@/components/admin-panel/Icon";
import { useGeneralSettings } from "@/components/providers/GeneralSettingsProvider";
import { isValidEmail } from "@/components/auth/helpers";
import Toast from "@/components/auth/Toast";
import Recaptcha from "@/components/auth/Recaptcha";
import AdminAuthLayout from "./AdminAuthLayout";

export default function AdminForgotPasswordForm() {
  const { enableRecaptcha } = useGeneralSettings();
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState(false);
  const [recaptchaToken, setRecaptchaToken] = useState("");
  const [recaptchaKey, setRecaptchaKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [toast, setToast] = useState({ message: "", visible: false, variant: "success" });

  const toastTimerRef = useRef(null);

  function showToast(message, variant = "success") {
    setToast({ message, visible: true, variant });
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast((t) => ({ ...t, visible: false })), 5000);
  }

  function dismissToast() {
    clearTimeout(toastTimerRef.current);
    setToast((t) => ({ ...t, visible: false }));
  }

  async function handleSubmit(e) {
    e.preventDefault();

    const invalid = !isValidEmail(email);
    setEmailError(invalid);
    if (invalid) {
      showToast("Enter a valid email address", "error");
      return;
    }
    if (enableRecaptcha && !recaptchaToken) {
      showToast("Please complete the reCAPTCHA verification.", "error");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin-auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, recaptchaToken }),
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.error || "Unable to send a reset link.");
      }
      setSent(true);
      showToast("Reset link sent");
    } catch (error) {
      showToast(error.message, "error");
      setRecaptchaToken("");
      setRecaptchaKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  }

  if (sent) {
    return (
      <AdminAuthLayout
        title="Check your email"
        footer={
          <Link href="/admin/login" className="font-semibold text-primary-600 dark:text-accent-400 hover:underline">
            Back to sign in
          </Link>
        }
      >
        <div className="text-center space-y-5">
          <span className="inline-flex w-14 h-14 rounded-2xl bg-primary-500/10 dark:bg-accent-500/10 text-primary-600 dark:text-accent-400 items-center justify-center mx-auto">
            <Icon name="mail" className="w-6 h-6" />
          </span>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            If <span className="font-semibold text-slate-800 dark:text-white">{email}</span> matches a staff account,
            we sent a password reset link to it.
          </p>
          <button
            type="button"
            onClick={() => setSent(false)}
            className="text-sm font-semibold text-primary-600 dark:text-accent-400 hover:underline"
          >
            Didn&apos;t get it? Try another email
          </button>
        </div>

        <Toast message={toast.message} visible={toast.visible} variant={toast.variant} onDismiss={dismissToast} />
      </AdminAuthLayout>
    );
  }

  return (
    <AdminAuthLayout
      title="Forgot your password?"
      subtitle="Enter your staff email and we'll send you a reset link."
      footer={
        <Link href="/admin/login" className="font-semibold text-primary-600 dark:text-accent-400 hover:underline">
          Back to sign in
        </Link>
      }
    >
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <div>
          <label className="field-label" htmlFor="admin-forgot-email">
            Email Address
          </label>
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400">
              <Icon name="mail" className="w-4 h-4" />
            </span>
            <input
              id="admin-forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@shopweddingband.com"
              aria-label="Email address"
              autoComplete="email"
              className={`field-input pl-10${
                emailError
                  ? " !border-red-400 focus:!border-red-400 !bg-red-50 focus:!bg-red-50 dark:!bg-red-500/10 dark:focus:!bg-red-500/10"
                  : ""
              }`}
            />
          </div>
          {emailError && <p className="text-xs text-error mt-1">Enter a valid email address.</p>}
        </div>

        {enableRecaptcha && <Recaptcha key={recaptchaKey} onChange={setRecaptchaToken} />}

        <button
          type="submit"
          disabled={submitting}
          className="w-full h-11 rounded-xl bg-primary-500 dark:bg-accent-500 hover:bg-primary-600 dark:hover:bg-accent-600 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-60"
        >
          {submitting ? "Sending…" : "Send Reset Link"}
        </button>
      </form>

      <Toast message={toast.message} visible={toast.visible} variant={toast.variant} onDismiss={dismissToast} />
    </AdminAuthLayout>
  );
}
