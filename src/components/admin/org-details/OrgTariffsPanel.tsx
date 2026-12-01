import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Crown, Save} from "lucide-react";
import { toast } from "sonner";
import { SUBSCRIPTION_PLANS, formatStorageSize, getPlanInfo, type SubscriptionPlan } from "@/constants/subscriptionPlans";
import { ORG_FEATURE_CATALOG } from "@/constants/orgFeatureCatalog";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { OrganizationBillingHoldPanel } from './OrganizationBillingHoldPanel';

interface OrgTariffsPanelProps {
  organizationId: string;
  subscriptionPlan: string;
  onSubscriptionPlanChanged: (plan: SubscriptionPlan) => void;
  tariffIsPaid: boolean;
  setTariffIsPaid: (paid: boolean) => void;
  planInfo: ReturnType<typeof getPlanInfo>;
  tariffCustomLabel: string;
  setTariffCustomLabel: (v: string) => void;
  tariffPaidUntil: string;
  setTariffPaidUntil: (v: string) => void;
  isSavingTariff: boolean;
  saveTariffSettings: () => Promise<void>;
  customLimits: {
    maxCourses: number | null;
    maxStudents: number | null;
    maxTrainedPerMonth: number | null;
    aiGenerationsLimit: number | null;
    storageLimitBytes: number | null;
  };
  setCustomLimits: React.Dispatch<React.SetStateAction<{
    maxCourses: number | null;
    maxStudents: number | null;
    maxTrainedPerMonth: number | null;
    aiGenerationsLimit: number | null;
    storageLimitBytes: number | null;
  }>>;
  customCategories: string[];
  setCustomCategories: React.Dispatch<React.SetStateAction<string[]>>;
  customPrice: number | null;
  setCustomPrice: (v: number | null) => void;
  customDiscount: number | null;
  setCustomDiscount: (v: number | null) => void;
}

export function OrgTariffsPanel({
  organizationId, subscriptionPlan, onSubscriptionPlanChanged, tariffIsPaid, setTariffIsPaid, planInfo,
  tariffCustomLabel, setTariffCustomLabel, tariffPaidUntil, setTariffPaidUntil,
  isSavingTariff, saveTariffSettings, customLimits, setCustomLimits,
  customCategories, setCustomCategories, customPrice, setCustomPrice, customDiscount, setCustomDiscount }: OrgTariffsPanelProps) {
  const [changingPlan, setChangingPlan] = useState(false);
  const planDefaultLimits = {
    maxCourses: planInfo.limits.maxCourses,
    maxStudents: planInfo.limits.maxStudents,
    maxTrainedPerMonth: planInfo.limits.maxTrainedPerMonth,
    aiGenerationsLimit: subscriptionPlan === "free" ? 3 : -1,
  };

  return (
    <div className="space-y-4">
      <OrganizationBillingHoldPanel key={organizationId} organizationId={organizationId} />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Crown className="w-5 h-5" />Тарифный план</CardTitle>
          <CardDescription>Управление тарифом и индивидуальными лимитами</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-3">
            <Label>Текущий тариф</Label>
            <Select value={subscriptionPlan || 'free'} disabled={changingPlan} onValueChange={async (val) => {
              setChangingPlan(true);
              try {
                const { error } = await supabase.from("organizations").update({ subscription_plan: val } as any).eq("id", organizationId);
                if (error) throw error;
                onSubscriptionPlanChanged(val as SubscriptionPlan);
                toast.success(`Тариф изменён на "${getPlanInfo(val as SubscriptionPlan).name}"`);
              } catch {
                toast.error("Ошибка смены тарифа");
              } finally {
                setChangingPlan(false);
              }
            }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.values(SUBSCRIPTION_PLANS).map(plan => (
                  <SelectItem key={plan.id} value={plan.id}>
                    {plan.price === 0 ? plan.name : `${plan.name} — ${plan.price.toLocaleString("ru-RU")} ₽/мес`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Кастомная метка тарифа</Label>
            <Input value={tariffCustomLabel} onChange={(e) => setTariffCustomLabel(e.target.value)} placeholder="Например: VIP, Партнёр, Тестовый" />
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Switch id="tariff-payment-confirmed" checked={tariffIsPaid} onCheckedChange={setTariffIsPaid} />
              <Label htmlFor="tariff-payment-confirmed">Оплата подтверждена</Label>
            </div>
            <p className="text-sm text-muted-foreground">Подтвердите после получения оплаты. Дата сама по себе не подтверждает оплату.</p>
          </div>
          <div className="space-y-2">
            <Label>Оплачен до</Label>
            <Input type="date" value={tariffPaidUntil} onChange={(e) => setTariffPaidUntil(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Индивидуальные лимиты</CardTitle>
          <CardDescription>Переопределяют стандартные лимиты тарифа. Оставьте пустым для использования значений тарифа.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {([
            { key: 'maxCourses' as const, label: 'Макс. курсов' },
            { key: 'maxStudents' as const, label: 'Учеников в месяц (назначен курс)' },
            { key: 'maxTrainedPerMonth' as const, label: 'Завершённых обучений в месяц' },
            { key: 'aiGenerationsLimit' as const, label: 'ИИ-генераций' },
          ] as const).map(({ key, label }) => (
            <div key={key} className="flex items-center gap-4">
              <Label className="w-44 shrink-0">{label}</Label>
              <Input type="number" className="w-32"
                value={customLimits[key] === -1 ? '' : (customLimits[key] ?? '')}
                disabled={customLimits[key] === -1}
                onChange={(e) => setCustomLimits(prev => ({ ...prev, [key]: e.target.value ? Number(e.target.value) : null }))}
                placeholder={planDefaultLimits[key] === -1 ? "По тарифу: безлимит" : `По тарифу: ${planDefaultLimits[key]}`} />
              <div className="flex items-center gap-2">
                <Switch checked={customLimits[key] === -1} onCheckedChange={(checked) => setCustomLimits(prev => ({ ...prev, [key]: checked ? -1 : null }))} />
                <span className="text-sm text-muted-foreground">Безлимит</span>
              </div>
            </div>
          ))}
          <div className="flex items-center gap-4">
            <Label className="w-44 shrink-0">Хранилище (ГБ)</Label>
            <Input type="number" className="w-32"
              value={customLimits.storageLimitBytes === -1 ? '' : (customLimits.storageLimitBytes != null ? Math.round(customLimits.storageLimitBytes / 1073741824) : '')}
              disabled={customLimits.storageLimitBytes === -1}
              onChange={(e) => setCustomLimits(prev => ({ ...prev, storageLimitBytes: e.target.value ? Number(e.target.value) * 1073741824 : null }))}
              placeholder={`По тарифу: ${formatStorageSize(planInfo.limits.storageBytes)}`} />
            <div className="flex items-center gap-2">
              <Switch checked={customLimits.storageLimitBytes === -1} onCheckedChange={(checked) => setCustomLimits(prev => ({ ...prev, storageLimitBytes: checked ? -1 : null }))} />
              <span className="text-sm text-muted-foreground">Безлимит</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Индивидуальная цена</CardTitle>
          <CardDescription>Задайте индивидуальную стоимость и скидку.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Цена тарифа «{planInfo.name}»: <span className="font-medium text-foreground">{planInfo.price.toLocaleString()} ₽/мес</span></p>
          <div className="flex items-center gap-4">
            <Label className="w-44 shrink-0">Цена (₽/мес)</Label>
            <Input type="number" className="w-40" value={customPrice ?? ''} onChange={(e) => setCustomPrice(e.target.value ? Number(e.target.value) : null)} placeholder="По тарифу" />
          </div>
          <div className="flex items-center gap-4">
            <Label className="w-44 shrink-0">Скидка (₽)</Label>
            <Input type="number" className="w-40" min={0} value={customDiscount ?? ''} onChange={(e) => setCustomDiscount(e.target.value ? Number(e.target.value) : null)} placeholder="0" />
          </div>
          {(customPrice != null || customDiscount != null) && (
            <p className="text-sm text-muted-foreground">
              Итого к оплате: {Math.max(0, (customPrice ?? planInfo.price) - (customDiscount ?? 0)).toLocaleString()} ₽/мес
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Индивидуальные возможности</CardTitle>
          <CardDescription>Включите функции, которые будут доступны организации независимо от тарифа.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {ORG_FEATURE_CATALOG.map(({ key, label, description, icon: Icon, minPlan }) => {
              const minPlanName = getPlanInfo(minPlan).name;
              const checked = customCategories.includes(key);
              return (
                <label
                  key={key}
                  className="flex items-start gap-2 p-3 rounded-lg border cursor-pointer hover:bg-muted/50 transition-colors"
                  title={description}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 mt-0.5 rounded border-primary accent-primary shrink-0"
                    checked={checked}
                    onChange={(e) => {
                      if (e.target.checked) setCustomCategories(prev => [...prev, key]);
                      else setCustomCategories(prev => prev.filter(c => c !== key));
                    }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Icon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span className="text-sm font-medium truncate">{label}</span>
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{description}</div>
                    <div className="text-[10px] text-muted-foreground/70 mt-1">с тарифа «{minPlanName}»</div>
                  </div>
                </label>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Button onClick={saveTariffSettings} disabled={isSavingTariff}>
        {isSavingTariff ? <SigmaSpinner size="sm" className="mr-2" /> : <Save className="w-4 h-4 mr-2" />}
        Сохранить тарифные настройки
      </Button>
    </div>
  );
}
