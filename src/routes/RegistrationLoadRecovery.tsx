import { Capacitor } from "@capacitor/core";
import { Link, useLocation } from "react-router-dom";
import { SUBSCRIPTION_PLANS } from "@/constants/subscriptionPlans";
import { organizationRegistrationHref } from "@/utils/authReturn";

// Older workers serve the cached app for bare navigations. A real link with
// a query fetches a fresh document, without touching the original tab.
export function registrationRecoveryHref(pathname: string, search: string) {
  const source = new URLSearchParams(search);
  const target = new URLSearchParams(organizationRegistrationHref(source).split("?")[1]);
  const plan = source.get("plan");
  if (plan && Object.prototype.hasOwnProperty.call(SUBSCRIPTION_PLANS, plan)) target.set("plan", plan);
  for (const key of ["ref", "partner_ref"]) {
    const ref = source.get(key);
    if (ref && /^[A-Za-z0-9_-]{1,80}$/.test(ref)) target.set(key, ref);
  }
  target.set("__sintagma_register", "1");
  return (pathname === "/register" ? "/register" : "/register-organization") + "?" + target;
}

export function RegistrationLoadRecovery() {
  const { pathname, search } = useLocation();
  return (
    <main className="grid min-h-screen place-items-center bg-background px-6 text-center">
      <section role="alert" className="max-w-md space-y-5">
        <h1 className="font-display text-3xl">Не удалось открыть регистрацию</h1>
        {Capacitor.isNativePlatform() ? (
          <p>Проверьте соединение и откройте приложение снова.</p>
        ) : (
          <>
            <p className="text-muted-foreground">
              Проверьте соединение и откройте форму в новой вкладке. Выбранный тариф сохранится.
              Эта вкладка останется открытой.
            </p>
            <a href={registrationRecoveryHref(pathname, search)} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center rounded-xl bg-primary px-5 py-3 font-medium text-primary-foreground">
              Открыть регистрацию в новой вкладке
            </a>
          </>
        )}
        <Link to="/login" className="block text-sm underline underline-offset-4">Перейти ко входу</Link>
      </section>
    </main>
  );
}
