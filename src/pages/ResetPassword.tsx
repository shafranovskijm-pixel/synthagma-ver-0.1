import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { AccessLayout } from "@/components/journey/AccessLayout";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link, useNavigate } from "react-router-dom";
import { Lock, CheckCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { getErrorMessage } from "@/utils/handleSupabaseError";

const ResetPassword = () => {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [linkExpired, setLinkExpired] = useState(false);
  const [showRecoveryHelp, setShowRecoveryHelp] = useState(false);

  const navigate = useNavigate();
  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    const accessToken = hashParams.get('access_token');

    if (!accessToken) {
      const queryParams = new URLSearchParams(window.location.search);
      if (!queryParams.get('code')) {
        setShowRecoveryHelp(true);
      }
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!password || !confirmPassword) {
      toast.error("Ошибка", { description: "Заполните все поля" });
      return;
    }

    if (password.length < 8) {
      toast.error("Ошибка", { description: "Пароль должен быть не менее 8 символов" });
      return;
    }

    if (password !== confirmPassword) {
      toast.error("Ошибка", { description: "Пароли не совпадают" });
      return;
    }

    setIsLoading(true);

    const { error } = await supabase.auth.updateUser({
      password: password,
    });

    if (error) {
      const description = getErrorMessage(error);
      toast.error("Не удалось сохранить пароль", { description });
      const lower = (error.message || "").toLowerCase();
      const code = (error as { code?: string }).code;
      if (
        code === "session_not_found" ||
        code === "invalid_token" ||
        code === "otp_expired" ||
        /session|expired|invalid.*flow|invalid.*token/.test(lower)
      ) {
        setLinkExpired(true);
      }
      setPassword("");
      setConfirmPassword("");
    } else {
      setIsSuccess(true);
      toast.success("Успешно!", { description: "Пароль успешно изменён" });

      setTimeout(() => {
        navigate("/login");
      }, 2000);
    }

    setIsLoading(false);
  };

  if (isSuccess) {
    return (
      <AccessLayout kind="reset">
        <CheckCircle className="mb-6 size-11 text-primary" aria-hidden />
        <h1>Пароль изменён</h1>
        <p className="sj-access-subhead" role="status">Через несколько секунд откроется страница входа.</p>
        <Link to="/login" className="sj-login-submit">Перейти ко входу</Link>
      </AccessLayout>
    );
  }

  return (
    <AccessLayout kind="reset">
      <h1>Новый <span>пароль</span></h1>
      <p className="sj-access-subhead">Укажите новый пароль для входа в СИНТАГМУ.</p>
      {showRecoveryHelp && !linkExpired && (
        <div className="sj-access-expired mb-6 text-sm" role="status">
          <p>Если вы открыли эту страницу без письма для восстановления, запросите ссылку и перейдите по ней из почты.</p>
          <Link to="/login?recovery=1" className="mt-3 inline-flex text-primary hover:underline">Запросить ссылку для восстановления</Link>
        </div>
      )}
      <form method="post" onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-2">
          <Label htmlFor="password">Новый пароль</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
            <Input
              id="password"
              type="password"
              placeholder="••••••••"
              className="pl-10 h-12 rounded-xl"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isLoading}
              autoComplete="new-password"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Минимум 8 символов. Не должен совпадать со старым паролем.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Подтвердите пароль</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
            <Input
              id="confirmPassword"
              type="password"
              placeholder="••••••••"
              className="pl-10 h-12 rounded-xl"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={isLoading}
              autoComplete="new-password"
            />
          </div>
        </div>

        {linkExpired && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm space-y-2">
            <p className="text-destructive font-medium">Ссылка для сброса устарела</p>
            <p className="text-muted-foreground">Запросите новую ссылку для восстановления пароля.</p>
            <Link to="/login?recovery=1" className="inline-flex text-primary hover:underline">
              Запросить новую ссылку
            </Link>
          </div>
        )}

        <Button
          type="submit"
          className="sj-login-submit"
          disabled={isLoading}
        >
          {isLoading ? (
            <>
              <SigmaSpinner className="mr-2" />
              Сохранение...
            </>
          ) : (
            "Сохранить пароль"
          )}
        </Button>
      </form>
    </AccessLayout>
  );
};

export default ResetPassword;
