import { Button } from "@/components/ui/button";
import { AccessLayout } from "@/components/journey/AccessLayout";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "react-router-dom";
import { Mail, Lock, User, Building, Phone, Info, CheckCircle2, Tag, Check } from "lucide-react";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { useRegisterOrganization } from "@/hooks/useRegisterOrganization";
import { ReferralBanner } from "@/components/partner/ReferralBanner";
import { getRefCode } from "@/utils/referralCookie";

const RegisterOrganization = () => {
  const h = useRegisterOrganization();

  if (h.loading) {
    return <div className="sj-login sj-login-loading"><SigmaSpinner size="lg" /></div>;
  }

  return (
    <AccessLayout kind="register" loginTo={h.loginTarget}>
      <h1>Регистрация <span>организации</span></h1>
      <p className="sj-access-subhead">Заполните данные организации и укажите почту для входа в кабинет.</p>

      <div className="mb-4"><ReferralBanner code={getRefCode()} context="register" /></div>

      {/* Selected Plan Card */}
      {h.selectedPlan !== 'free' && (
        <div className="sj-access-plan">
          <div className="flex items-center justify-between mb-2">
            <span className="font-display font-semibold text-lg">{h.planInfo.name}</span>
            <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full">{h.planInfo.description}</span>
          </div>
          <div className="flex items-baseline gap-2">
            {h.promoApplied ? (
              <>
                <span className="font-display text-2xl font-bold text-primary">{Math.round(h.planInfo.price * (1 - h.promoDiscount / 100)).toLocaleString('ru-RU')} ₽/мес</span>
                <span className="text-sm text-muted-foreground line-through">{h.planInfo.price.toLocaleString('ru-RU')} ₽/мес</span>
                <span className="text-xs font-semibold text-green-600 bg-green-500/10 px-2 py-0.5 rounded-full">−{h.promoDiscount}%</span>
              </>
            ) : (
              <span className="font-display text-2xl font-bold">{h.planInfo.price.toLocaleString('ru-RU')} ₽/мес</span>
            )}
          </div>
          <div className="mt-3 flex gap-2">
            <div className="relative flex-1">
              <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input aria-label="Промокод" placeholder="Промокод" className="pl-9 h-10 rounded-xl uppercase" value={h.promoCode} onChange={(e) => { h.setPromoCode(e.target.value.toUpperCase()); if (h.promoApplied) { h.setPromoApplied(false); h.setPromoDiscount(0); } }} disabled={h.isLoading} />
            </div>
            <Button type="button" variant={h.promoApplied ? "default" : "outline"} className={`h-10 rounded-xl px-4 ${h.promoApplied ? 'bg-green-600 hover:bg-green-700 text-white' : ''}`} onClick={h.handleCheckPromo} disabled={h.isLoading || h.isCheckingPromo || !h.promoCode.trim()}>
              {h.isCheckingPromo ? <SigmaSpinner size="sm" /> : h.promoApplied ? <><Check className="w-4 h-4 mr-1" /> Применён</> : "Применить"}
            </Button>
          </div>
        </div>
      )}

      <form method="post" onSubmit={h.handleSubmit} className="space-y-4">
        {/* INN */}
        <div className="sj-access-inn space-y-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center"><Building className="w-4 h-4 text-primary" aria-hidden /></div>
            <div>
              <Label htmlFor="inn" className="text-base font-medium">ИНН организации</Label>
              <p id="inn-hint" className="text-xs text-muted-foreground">При регистрации заполните реквизиты вручную. Поиск по ИНН доступен в кабинете после входа.</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Input id="inn" type="text" placeholder="10 или 12 цифр" aria-describedby="inn-hint" inputMode="numeric" className="h-12 rounded-xl flex-1 bg-background" value={h.inn} onChange={(e) => { h.setInn(e.target.value.replace(/\D/g, '').slice(0, 12)); }} disabled={h.isLoading || h.isLoadingInn} />
            <Button type="button" variant={h.innLoaded ? "default" : "outline"} className={`h-12 rounded-xl px-4 ${h.innLoaded ? 'bg-sigma-green hover:bg-sigma-green/90' : ''}`} onClick={h.loadCompanyByInn} disabled={h.isLoading || h.isLoadingInn}>
              {h.isLoadingInn ? <SigmaSpinner size="sm" /> : h.innLoaded ? <><CheckCircle2 className="w-4 h-4 mr-2" />Загружено</> : <><Info className="w-4 h-4 mr-2" aria-hidden />О поиске</>}
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="orgName">Название организации *</Label>
          <div className="relative"><Building className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" /><Input id="orgName" autoComplete="organization" type="text" placeholder="ООО «Компания»" className="pl-10 h-12 rounded-xl" value={h.orgName} onChange={(e) => h.setOrgName(e.target.value)} disabled={h.isLoading} /></div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="contactName">Контактное лицо *</Label>
          <div className="relative"><User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" /><Input id="contactName" autoComplete="name" type="text" placeholder="Иван Иванов" className="pl-10 h-12 rounded-xl" value={h.contactName} onChange={(e) => h.setContactName(e.target.value)} disabled={h.isLoading} /></div>
        </div>
        <label htmlFor="register-driving-school" className="flex items-start gap-3 rounded-xl border p-3">
          <input id="register-driving-school" type="checkbox" className="mt-1 h-4 w-4" checked={h.isDrivingSchool} onChange={event => h.setIsDrivingSchool(event.target.checked)} disabled={h.isLoading} />
          <span><span className="font-medium">Моя организация — автошкола</span><span className="block text-sm text-muted-foreground mt-1">Добавить контур автошколы: расписание, практика и учёт. Выбор можно изменить в профиле организации.</span></span>
        </label>
        <div className="sj-access-small-grid grid grid-cols-2 gap-4">
          <div className="space-y-2"><Label htmlFor="kpp">КПП</Label><Input id="kpp" type="text" placeholder="123456789" className="h-12 rounded-xl" value={h.kpp} onChange={(e) => h.setKpp(e.target.value.replace(/\D/g, '').slice(0, 9))} disabled={h.isLoading} /></div>
          <div className="space-y-2"><Label htmlFor="ogrn">ОГРН</Label><Input id="ogrn" type="text" placeholder="1234567890123" className="h-12 rounded-xl" value={h.ogrn} onChange={(e) => h.setOgrn(e.target.value.replace(/\D/g, '').slice(0, 15))} disabled={h.isLoading} /></div>
        </div>
        <div className="space-y-2"><Label htmlFor="address">Юридический адрес</Label><Input id="address" type="text" placeholder="г. Москва, ул. Примерная, д. 1" className="h-12 rounded-xl" value={h.address} onChange={(e) => h.setAddress(e.target.value)} disabled={h.isLoading} /></div>
        <div className="space-y-2"><Label htmlFor="directorName">Руководитель</Label><Input id="directorName" type="text" placeholder="Иванов Иван Иванович" className="h-12 rounded-xl" value={h.directorName} onChange={(e) => h.setDirectorName(e.target.value)} disabled={h.isLoading} /></div>
        <div className="space-y-2"><Label htmlFor="phone">Телефон *</Label><div className="relative"><Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" /><Input id="phone" autoComplete="tel" type="tel" placeholder="+7 (999) 123-45-67" className="pl-10 h-12 rounded-xl" value={h.phone} onChange={(e) => h.setPhone(e.target.value)} disabled={h.isLoading} required /></div></div>
        <div className="space-y-2"><Label htmlFor="email">Email *</Label><div className="relative"><Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" /><Input id="email" autoComplete="email" type="email" placeholder="org@company.com" className="pl-10 h-12 rounded-xl" value={h.email} onChange={(e) => h.setEmail(e.target.value)} disabled={h.isLoading} /></div></div>
        <div className="space-y-2"><Label htmlFor="password">Пароль *</Label><div className="relative"><Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" /><Input id="password" autoComplete="new-password" type="password" placeholder="Минимум 6 символов" className="pl-10 h-12 rounded-xl" value={h.password} onChange={(e) => h.setPassword(e.target.value)} disabled={h.isLoading} /></div></div>
        <div className="space-y-2"><Label htmlFor="confirmPassword">Подтвердите пароль *</Label><div className="relative"><Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" /><Input id="confirmPassword" autoComplete="new-password" type="password" placeholder="Повторите пароль" className="pl-10 h-12 rounded-xl" value={h.confirmPassword} onChange={(e) => h.setConfirmPassword(e.target.value)} disabled={h.isLoading} /></div></div>

        <Button type="submit" className="sj-login-submit" disabled={h.isLoading}>
          {h.isLoading ? <><SigmaSpinner className="mr-2" />Регистрация…</> : "Зарегистрировать организацию"}
        </Button>
      </form>

      <p className="text-center text-muted-foreground mt-8">
        Уже есть аккаунт?{" "}<Link to={h.loginTarget} className="text-primary hover:underline font-medium">Войти</Link>
      </p>
    </AccessLayout>
  );
};

export default RegisterOrganization;
