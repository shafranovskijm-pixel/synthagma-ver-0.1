import { useState, useEffect, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Mail, Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { PendingAccountDeletionLink } from "@/components/account/PendingAccountDeletionLink";
import { supabase } from "@/integrations/supabase/client";
import { safeInvoke } from "@/utils/safeInvoke";
import { getBaseUrl } from "@/utils/getBaseUrl";
import { toast } from "sonner";
import { getErrorMessage } from "@/utils/handleSupabaseError";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { AccessSuspendedNotice } from "@/components/auth/AccessSuspendedNotice";
import { AccountLoadError } from "@/components/auth/AccountLoadError";
import { SmartLoadingFallback } from "@/components/SmartLoadingFallback";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { organizationRegistrationTarget, organizationRegistrationHref, isDrivingInvitationTarget } from "@/utils/authReturn";
import { resolveLoginDestination } from "@/utils/loginDestination";
import { consumeLegacyLoginPrefill } from "@/utils/credentialPrivacy";
import "./Login.css";

const Login = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [prefill, setPrefill] = useState<ReturnType<typeof consumeLegacyLoginPrefill>>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(() => searchParams.get("recovery") === "1");
  const [isResetting, setIsResetting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const { signIn, user, userRole, loading, authError, retryAuth, signOut } = useAuth();
  const navigate = useNavigate();
  const isDrivingInvitation = isDrivingInvitationTarget(searchParams.get("next"));

  // The initial privacy guard already removed legacy credentials from the URL.
  useEffect(() => {
    const initial = consumeLegacyLoginPrefill();
    if (initial) setPrefill(initial);
  }, []);

  useEffect(() => {
    if (!user || loading || !userRole || authError) return;
    let cancelled = false;
    resolveLoginDestination(user.id, userRole, searchParams.get("next")).then((target) => {
      if (!cancelled) navigate(target, { replace: true });
    });
    return () => { cancelled = true; };
  }, [user, userRole, loading, authError, navigate, searchParams]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isLoading) return;

    // Password managers may fill the form without dispatching a change event.
    const fields = new FormData(e.currentTarget);
    const identifier = String(fields.get("username") || "").trim();
    const cleanPassword = String(fields.get("password") || "").trim();
    if (!identifier || !cleanPassword) {
      toast.error("Ошибка", { description: "Заполните все поля" });
      return;
    }

    setIsLoading(true);
    try {
      let signInEmail = identifier;
      if (!identifier.includes("@")) {
        const cleanLogin = identifier.toLowerCase();
        const { data: lookupResult, error: lookupError } = await supabase
          .rpc("public_lookup_user_by_login", { login_input: cleanLogin });
        if (lookupError || !lookupResult?.length) {
          toast.error("Ошибка входа", { description: "Неверный логин или пароль" });
          return;
        }
        signInEmail = `${cleanLogin}@student.local`;
      }

      const { error } = await signIn(signInEmail, cleanPassword);
      if (error) {
        const friendly = error.message === "Invalid login credentials"
          ? "Неверный логин или пароль"
          : getErrorMessage(error, "Сервис временно недоступен. Попробуйте через минуту или откройте «Не загружается?» ниже.");
        toast.error("Ошибка входа", { description: friendly });
      }
      // Only a confirmed server role allows the navigation effect above to run.
    } catch (error) {
      toast.error("Ошибка входа", {
        description: getErrorMessage(error, "Сервис временно недоступен. Попробуйте через минуту."),
      });
    } finally {
      setIsLoading(false);
    }
  };

  const toggleRecovery = (open: boolean) => {
    setShowForgotPassword(open);
    if (!open && searchParams.get("recovery") === "1") {
      const remaining = new URLSearchParams(searchParams);
      remaining.delete("recovery");
      setSearchParams(remaining, { replace: true });
    }
  };

  const handleForgotPassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isResetting) return;
    const email = String(new FormData(e.currentTarget).get("email") || "").trim();
    if (!email) return;
    setIsResetting(true);
    try {
      const response = await safeInvoke("send-password-reset", {
        body: { email, redirectTo: `${getBaseUrl()}/reset-password` },
      });
      if (response.error) throw response.error;
      toast.success("Письмо отправлено", { description: "Проверьте почту для восстановления пароля" });
      toggleRecovery(false);
    } catch (error) {
      toast.error("Ошибка", { description: getErrorMessage(error, "Не удалось отправить письмо") });
    } finally {
      setIsResetting(false);
    }
  };

  if (user && authError === "ACCESS_SUSPENDED") return <AccessSuspendedNotice onRetry={retryAuth} onSignOut={signOut} />;
  if (user && authError) return <AccountLoadError onRetry={retryAuth} />;
  if (user && !userRole) return <SmartLoadingFallback timeoutSec={12} label="Проверяем доступ к кабинету..." />;
  if (loading || user) {
    return <div className="sj-login sj-login-loading"><SigmaSpinner size="lg" /></div>;
  }

  return (
    <div className="sj-login">
      <header className="sj-login-wrap sj-login-bar">
        <Link to="/" className="sj-login-brand"><span aria-hidden="true">Σ</span>СИНТАГМА</Link>
        <Link to="/" className="sj-login-home">На главную <ArrowUpRight aria-hidden="true" size={18} /></Link>
      </header>

      <main className="sj-login-wrap sj-login-main">
        <img className="sj-login-glass" src="/journey/sigma.png" alt="" width="1254" height="1254" />
        <form className="sj-login-form" method="post" onSubmit={handleSubmit}>
          <h1>Вход<span className="sr-only"> в систему</span></h1>
          <p>Введите почту или логин, который вы получили в учебном центре.</p>
          <label htmlFor="login">Почта или логин</label>
          <div className="sj-login-field">
            <input id="login" name="username" type="text" autoComplete="username" autoCapitalize="none"
              autoCorrect="off" spellCheck={false} required defaultValue={prefill?.login} disabled={isLoading} />
            <Mail size={17} aria-hidden="true" />
          </div>
          <label htmlFor="password">Пароль</label>
          <div className="sj-login-field">
            <input id="password" name="password" type={showPassword ? "text" : "password"}
              autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              required defaultValue={prefill?.password} disabled={isLoading} />
            <button type="button" aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
              onClick={() => setShowPassword(value => !value)}>
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
          <button type="submit" className="sj-login-submit" disabled={isLoading}>
            {isLoading ? "Входим…" : <>Войти <ArrowRight size={19} aria-hidden="true" /></>}
          </button>
          <div className="sj-login-options">
            <button type="button" onClick={() => toggleRecovery(true)}>Забыли пароль?</button>
            <a href="/connection-check">Не загружается?</a>
          </div>
          <PendingAccountDeletionLink />
        </form>
      </main>

      <footer className="sj-login-wrap sj-login-end">
        {isDrivingInvitation ? (
          <p>Для приглашения нужен действующий общий аккаунт этой автошколы. Если аккаунта нет, обратитесь к владельцу школы. Регистрация новой организации для этого приглашения не подходит.</p>
        ) : (
          <>
            <span>Впервые в СИНТАГМЕ?</span>
            <a href={organizationRegistrationTarget(searchParams) === "/organization/driving-school" ? "/register-organization?module=driving-school" : organizationRegistrationHref(searchParams)} className="sj-login-register">
              Зарегистрировать организацию <ArrowUpRight size={18} aria-hidden="true" />
            </a>
          </>
        )}
        <Link to="/help">Помощь</Link>
      </footer>

      <Dialog open={showForgotPassword} onOpenChange={toggleRecovery}>
        <DialogContent className="sj-login-dialog">
          <DialogHeader>
            <DialogTitle>Восстановление пароля</DialogTitle>
            <DialogDescription>Введите почту, на которую зарегистрирован аккаунт.</DialogDescription>
          </DialogHeader>
          <form method="post" onSubmit={handleForgotPassword}>
            <label htmlFor="reset-email">Почта</label>
            <div className="sj-login-field">
              <input id="reset-email" name="email" type="email" autoComplete="email"
                required disabled={isResetting} />
              <Mail size={17} aria-hidden="true" />
            </div>
            <button type="submit" className="sj-login-submit" disabled={isResetting}>
              {isResetting ? "Отправляем…" : "Отправить ссылку"}
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Login;
