import { useRef, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface Props {
  accountLabel: string;
  onConfirm: () => Promise<void>;
}

export function SignOutEverywherePanel({ accountLabel, onConfirm }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const submitting = useRef(false);

  async function confirm() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await onConfirm();
      setOpen(false);
    } catch {
      setFailed(true);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MonitorSmartphone aria-hidden="true" className="h-5 w-5 shrink-0" />Сеансы
        </CardTitle>
        <CardDescription>
          Кнопка «Выйти» в кабинете завершает сеанс только в этом браузере. Она сохраняет вход на других устройствах и подключения сервисов.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <AlertDialog open={open} onOpenChange={next => {
          if (submitting.current) return;
          setFailed(false);
          setOpen(next);
        }}>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline" className="h-auto min-h-10 w-full whitespace-normal sm:w-auto">
              Выйти на всех устройствах
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg p-4 sm:p-6">
            <AlertDialogHeader className="min-w-0">
              <AlertDialogTitle>Выйти на всех устройствах?</AlertDialogTitle>
              <AlertDialogDescription>
                Сеансы аккаунта <strong className="break-all">{accountLabel}</strong> завершатся на всех устройствах, в том числе в этом браузере.
                Потребуется снова войти в СИНТАГМУ и заново подключить интеграции службы поддержки.
                Некоторые устройства запросят вход при следующем обновлении сеанса.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {failed && <p role="alert" className="text-sm text-destructive">
              Не удалось подтвердить выход на всех устройствах. Проверьте соединение и повторите попытку.
            </p>}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Отмена</AlertDialogCancel>
              <Button type="button" variant="destructive" disabled={busy} onClick={confirm}>
                {busy ? <span role="status">Завершаем сеансы…</span> : "Выйти везде"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
