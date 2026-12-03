import { useState, type FormEvent } from "react";
import { readSsoError, ssoLoginUrl } from "@trislabcompany/framework-ui";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Sparkles,
  TimerOff,
} from "lucide-react";
import { useAuth } from "@/auth/use-auth";
import { isTwoFactorInvalidError, isTwoFactorRequiredError, OperatorOnlyError } from "@/auth/api";
import { consumeSignedOutReason } from "@/auth/inactivity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DemoAccountsDialog } from "@/components/auth/demo-accounts-dialog";
import { TwoFactorStep } from "@/components/auth/two-factor-step";
import { ApiRequestError } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { env } from "@/env";
import type { DemoAccount } from "@/pages/login.demo-accounts";

// ────────────────────────────────────────────────────────────────────────
// Login — Trislab Admin operator sign-in.
// Chrome mirrors the dashboard's AuthShell: atmospheric orbs, Trislab logo
// lockup, warm-paper card with backdrop blur.
// The dev demo button ("Sign in with a demo account") opens the same
// popup dialog UX the dashboard uses — pick an account → fills
// email/password → instant sign-in (an operator always opens root). Gated on import.meta.env.DEV
// (admin has no runtime demoMode flag).
// Single sign-on goes through the console's web app, its BFF
// (/bff/sso/{provider}/login): it comes back here for the authenticator code
// when the account has one (ssoCodePending), or with ?ssoError= when it failed.
// ────────────────────────────────────────────────────────────────────────

type LocationState = { from?: { pathname: string } };
type Credentials = { email: string; password: string };

/** The provider's name on its button; a provider without one shows its configured name. */
const PROVIDER_NAMES: Record<string, "login.ssoProviderEntra" | "login.ssoProviderGoogle"> = {
  entra: "login.ssoProviderEntra",
  google: "login.ssoProviderGoogle",
};

export function LoginPage() {
  const { t } = useTranslation("auth");
  const { isAuthenticated, login, ssoCodePending, completeSsoTwoFactor } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as LocationState | null)?.from?.pathname ?? "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Surface why the previous session ended (read-and-clear, one-shot). Read
  // once at mount via the lazy initializer — React keeps the first call's
  // result (StrictMode's discarded second call sees the already-cleared key).
  const [notice] = useState<string | null>(() =>
    consumeSignedOutReason() === "inactivity" ? t("login.inactivityNotice") : null,
  );
  // Second factor. When the token call answers Identity.TwoFactorRequired the
  // credentials move here (component memory only — never storage) so the code
  // step can repeat the call with them. Cleared on back, on success, and with
  // the component on unmount.
  const [pending, setPending] = useState<Credentials | null>(null);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  // A failed single sign-on comes back with ?ssoError=; its code isn't shown, only that it failed.
  const [ssoFailed] = useState(() => readSsoError(location.search) !== undefined);
  // The code step of a single sign-on, until it is taken or dismissed.
  const [ssoCodeDismissed, setSsoCodeDismissed] = useState(false);
  const ssoCodeStep = ssoCodePending && !ssoCodeDismissed;

  if (isAuthenticated) {
    return <Navigate to={from} replace />;
  }

  const errorMessage = (err: unknown) =>
    err instanceof OperatorOnlyError
      ? t("login.operatorOnly")
      : err instanceof ApiRequestError
      ? err.problem?.detail ?? err.problem?.title ?? err.message
      : err instanceof Error
        ? err.message
        : t("login.errorFallback");

  const performLogin = async (creds: Credentials) => {
    setError(null);
    setSubmitting(true);
    try {
      await login(creds);
      navigate(from, { replace: true });
    } catch (err) {
      if (isTwoFactorRequiredError(err)) {
        // Right password, 2FA on: hold the credentials for the retry and drop
        // the password from the form field.
        setPending(creds);
        setPassword("");
        setShowPassword(false);
        setCode("");
        setCodeError(null);
        return;
      }
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  // Credentials + code ride in as one argument, read when the call is made,
  // not from state a pending request could see change underneath it.
  const verifyCode = async (attempt: Credentials & { twoFactorCode: string }) => {
    setCodeError(null);
    setSubmitting(true);
    try {
      await login(attempt);
      setPending(null);
      setCode("");
      navigate(from, { replace: true });
    } catch (err) {
      setCode("");
      setCodeError(isTwoFactorInvalidError(err) ? t("twoFactor.invalidCode") : errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const verifySsoCode = async (twoFactorCode: string) => {
    setCodeError(null);
    setSubmitting(true);
    try {
      await completeSsoTwoFactor(twoFactorCode);
      setCode("");
      navigate(from, { replace: true });
    } catch (err) {
      setCode("");
      setCodeError(isTwoFactorInvalidError(err) ? t("twoFactor.invalidCode") : errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const onBackToPassword = () => {
    setPending(null);
    setCode("");
    setCodeError(null);
    setError(null);
  };

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await performLogin({ email, password });
  };

  // Demo picker → reflect the chosen creds in the form, then sign in instantly.
  const onPickDemo = (account: DemoAccount) => {
    setEmail(account.email);
    setPassword(account.password);
    void performLogin({ email: account.email, password: account.password });
  };

  return (
    <>
      {/* ── Outer shell — matches dashboard AuthShell exactly ─────────── */}
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[var(--color-background)] px-5 py-8 sm:py-12">
        {/* Atmospheric background orbs */}
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          <div
            className="absolute -top-[25%] -left-[15%] h-[70vw] w-[70vw] rounded-full blur-[140px]"
            style={{ backgroundColor: "color-mix(in oklab, var(--color-primary) 5%, transparent)" }}
          />
          <div
            className="absolute -bottom-[20%] -right-[10%] h-[55vw] w-[55vw] rounded-full blur-[120px]"
            style={{ backgroundColor: "color-mix(in oklab, var(--color-primary) 7%, transparent)" }}
          />
          <div
            className="absolute top-[10%] right-[5%] h-[30vw] w-[30vw] rounded-full blur-[80px]"
            style={{ backgroundColor: "color-mix(in oklab, var(--color-primary) 2.5%, transparent)" }}
          />
        </div>

        {/* Card column */}
        <div className="relative z-10 w-full max-w-[420px] tl-enter tl-enter-1">
          {/* ── Brand lockup — same as dashboard AuthShell ─────────────── */}
          <div className="mb-8 flex flex-col items-center">
            <div className="flex items-center gap-2.5">
              <span aria-hidden className="brand-mark grid size-9 shrink-0 place-items-center rounded-lg font-display text-[15px] font-bold text-[var(--color-primary-foreground)]">T</span>
              <span className="font-display text-[26px] font-semibold tracking-tight text-[var(--color-foreground)]">
                Tris<span className="text-[var(--color-primary)]">lab</span>
              </span>
            </div>
            <div className="mt-3 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground/70">
              <span aria-hidden className="h-px w-6 bg-[var(--color-border)]" />
              <span>{t("tagline.platformAdmin")}</span>
              <span aria-hidden className="h-px w-6 bg-[var(--color-border)]" />
            </div>
          </div>

          {/* Form card */}
          <div className="rounded-xl border border-[var(--color-border)] bg-card/85 shadow-[0_1px_3px_color-mix(in_oklab,var(--shadow-color)_4%,transparent),0_8px_24px_color-mix(in_oklab,var(--shadow-color)_6%,transparent)] backdrop-blur-xl">
            <div className="px-6 py-7 sm:px-8 sm:py-9">
              {ssoCodeStep ? (
                <TwoFactorStep
                  email=""
                  code={code}
                  onCodeChange={setCode}
                  onSubmit={() => void verifySsoCode(code)}
                  onBack={() => setSsoCodeDismissed(true)}
                  submitting={submitting}
                  error={codeError}
                />
              ) : pending ? (
                <TwoFactorStep
                  email={pending.email}
                  code={code}
                  onCodeChange={setCode}
                  onSubmit={() => void verifyCode({ ...pending, twoFactorCode: code })}
                  onBack={onBackToPassword}
                  submitting={submitting}
                  error={codeError}
                />
              ) : (
                <>
                  <div className="mb-6 sm:mb-8">
                    <h1 className="mb-1.5 font-display text-[22px] font-semibold tracking-tight text-[var(--color-foreground)]">
                      {t("login.title")}
                    </h1>
                    <p className="text-[13px] text-[var(--color-muted-foreground)]">
                      {t("login.subtitle")}
                    </p>
                  </div>

                  {ssoFailed && (
                    <div
                      role="alert"
                      className="mb-5 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/6 px-3 py-2.5 text-[12.5px] leading-snug text-[var(--color-destructive)] tl-enter"
                    >
                      <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                      <span>{t("login.ssoFailed")}</span>
                    </div>
                  )}

                  {notice && (
                    <div
                      role="status"
                      className="mb-5 flex items-start gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-muted)] px-3 py-2.5 text-[12.5px] leading-snug text-[var(--color-muted-foreground)] tl-enter"
                    >
                      <TimerOff className="mt-0.5 size-3.5 shrink-0 text-[var(--color-muted-foreground)]" />
                      <span>{notice}</span>
                    </div>
                  )}

                  <form
                    onSubmit={onSubmit}
                    className="space-y-5"
                    noValidate
                    aria-describedby={error ? "login-error" : undefined}
                  >
                    {/* Email */}
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="email"
                        className="block text-[11.5px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]"
                      >
                        {t("login.email")}
                      </Label>
                      <Input
                        id="email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        autoComplete="email"
                        placeholder={t("login.emailPlaceholder")}
                        required
                        aria-invalid={error ? true : undefined}
                        className="h-11 text-[14px]"
                      />
                    </div>

                    {/* Password */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label
                          htmlFor="password"
                          className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]"
                        >
                          {t("login.password")}
                        </Label>
                        <Link
                          to="/forgot-password"
                          className="text-[11px] font-medium text-[var(--color-muted-foreground)] underline-offset-4 transition-colors hover:text-[var(--color-primary)] hover:underline"
                        >
                          {t("login.forgot")}
                        </Link>
                      </div>
                      <div className="relative">
                        <Input
                          id="password"
                          type={showPassword ? "text" : "password"}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          autoComplete="current-password"
                          placeholder={t("login.passwordPlaceholder")}
                          required
                          aria-invalid={error ? true : undefined}
                          className="h-11 pr-11 text-[14px]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                          className="absolute right-3.5 top-1/2 grid h-6 w-6 -translate-y-1/2 cursor-pointer place-items-center rounded text-[var(--color-muted-foreground)] transition-colors hover:text-[var(--color-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
                        >
                          {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </div>
                    </div>

                    {error && (
                      <div
                        id="login-error"
                        role="alert"
                        className={cn(
                          "tl-enter flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
                          "border-destructive/30",
                          "bg-destructive/6",
                          "text-[var(--color-destructive)]",
                        )}
                      >
                        <AlertCircle className="mt-0.5 size-4 shrink-0" />
                        <span className="leading-snug">{error}</span>
                      </div>
                    )}

                    <div className="pt-1.5">
                      <Button
                        type="submit"
                        disabled={submitting || !email || !password}
                        className="group h-11 w-full text-[14px] font-semibold"
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="size-4 animate-spin" />
                            <span>{t("login.submitting")}</span>
                          </>
                        ) : (
                          <>
                            <span>{t("login.submit")}</span>
                            <ArrowRight className="size-[14px] opacity-60 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100" />
                          </>
                        )}
                      </Button>
                    </div>
                  </form>

                  {env.ssoProviders.length > 0 && (
                    <div className="mt-5 space-y-2">
                      {env.ssoProviders.map((provider) => (
                        <a
                          key={provider}
                          href={ssoLoginUrl(provider, { returnUrl: from })}
                          className="flex h-11 w-full items-center justify-center rounded-lg border border-[var(--color-border)] text-[13.5px] font-medium text-[var(--color-foreground)] transition-colors hover:bg-[var(--color-muted)]"
                        >
                          {t("login.ssoSignIn", {
                            provider: PROVIDER_NAMES[provider] ? t(PROVIDER_NAMES[provider]) : provider,
                          })}
                        </a>
                      ))}
                    </div>
                  )}

                  {/* Demo accounts — dev-only, same dashed-button pattern as dashboard. */}
                  {import.meta.env.DEV && (
                    <div className="mt-7">
                      <button
                        type="button"
                        onClick={() => setDemoOpen(true)}
                        className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--color-primary)]/25 bg-transparent text-[12.5px] font-medium text-[var(--color-primary)]/70 transition-all duration-150 hover:border-[var(--color-primary)]/40 hover:bg-[var(--color-primary)]/[0.04] hover:text-[var(--color-primary)]"
                      >
                        <Sparkles className="size-[13px]" />
                        <span>{t("login.demoButton")}</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="mt-6 flex items-center justify-center gap-1.5 text-[11px] text-[var(--color-muted-foreground)]">
            <ShieldCheck className="size-3" />
            <span>{t("encrypted")}</span>
          </div>
          <p className="mt-4 text-center text-[10px] font-medium uppercase tracking-wider text-muted-foreground/50">
            {t("login.footer")}
          </p>
        </div>
      </div>

      {/* Demo dialog — rendered outside the shell to escape any overflow clipping. */}
      {import.meta.env.DEV && (
        <DemoAccountsDialog open={demoOpen} onOpenChange={setDemoOpen} onPick={onPickDemo} />
      )}
    </>
  );
}
