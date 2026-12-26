import { Icon } from "./Icons";
import { useState } from "react";
import {
  formatStorageSize, SUBSCRIPTION_PLANS, YEARLY_DISCOUNT, type PlanInfo, type SubscriptionPlan,
} from "@/constants/subscriptionPlans";
import { formatPriceRu, PLAN_ORDER } from "@/lib/pricingFeatureRows";
import { STUDENT_MONTHLY_QUOTA_DESCRIPTION, STUDENT_RECORDS_STORAGE_DESCRIPTION } from "@/lib/studentQuotaRules";
import { subscriptionQuoteKopecks } from "../../../supabase/functions/_shared/subscription-pricing";

const plans = PLAN_ORDER.map((id) => SUBSCRIPTION_PLANS[id]);
const hints: Partial<Record<SubscriptionPlan, string>> = {
  free: "Для первой пробной группы",
  start: "Обучение и рассылки",
  standard: "Обучение и продажи в CRM",
  professional: "Вебинары и большие потоки",
};
const quotas = [
  { id: "courses", key: "maxCourses", label: "Курсов в кабинете", short: "Курсы", unit: "курсов" },
  { id: "students", key: "maxStudents", label: "Слушателей в месяц", short: "Слушатели / мес.", unit: "слушателей в месяц" },
  { id: "completed", key: "maxTrainedPerMonth", label: "Завершений в месяц", short: "Завершения / мес.", unit: "завершений в месяц" },
] as const;
const example = { courses: "12", students: "80", completed: "70", needs: "0" };
const maxCount = 9_999_999;

const extras = [
  { label: "Email-рассылки", key: "emailCampaignsEnabled", link: "/feature/email-campaigns" },
  { label: "CRM и продажи", key: "salesCrmEnabled", link: "/feature/sales-crm" },
  { label: "Вебинары", key: "webinarsEnabled" },
] as const;

function price(plan: PlanInfo, yearly: boolean) {
  const rubles = plan.id === "free" ? 0 : subscriptionQuoteKopecks(plan.id, yearly ? 12 : 1) / 100;
  return formatPriceRu(rubles).replace(/\s/g, "\u202f") + "\u00a0₽";
}

const limit = (value: number) => value === -1 ? "Без лимита" : String(value);
const included = (enabled: boolean) => enabled ? "Да" : "—";

const comparison: { label: string; link?: string; value: (plan: PlanInfo) => string }[] = [
  ...quotas.map(({ short, key }) => ({ label: short, value: (p: PlanInfo) => limit(p.limits[key]) })),
  { label: "Хранилище файлов", value: ({ limits }) => limits.storageBytes === -1 ? "Без лимита" : formatStorageSize(limits.storageBytes) },
  { label: "Личные дела", value: () => "Без лимита" },
  ...extras.map((feature) => ({ ...feature, value: (p: PlanInfo) => included(p.limits[feature.key]) })),
  { label: "Видеосервис+", value: ({ limits }) => included(limits.videoServicePlus) },
  { label: "3D-тренажёры", value: ({ limits }) => limits.trainersEnabled ? "За доплату" : "—" },
  { label: "Подготовка сведений ФИС ФРДО", link: "/feature/frdo", value: ({ limits }) => included(limits.frdoEnabled) },
  { label: "Выгрузка специалистом ФИС ФРДО+", value: (p) => p.id === "professional" && p.limits.frdoEnabled ? "По согласованию" : "—" },
];

function recommend(values: typeof example) {
  const valid = quotas.every(({ id }) => {
    const count = Number(values[id]);
    return values[id] !== "" && Number.isInteger(count) && count >= 0 && count <= maxCount;
  });
  if (!valid) return null;

  const feature = extras[Number(values.needs) - 1];
  const exceeded = ({ limits }: PlanInfo) => quotas.find(({ key, id }) =>
    limits[key] !== -1 && Number(values[id]) > limits[key],
  );
  const index = plans.findIndex((p) => (!feature || p.limits[feature.key]) && !exceeded(p));
  if (index < 0) return null;

  const cheaper = plans[index - 1];
  let reason = "";
  if (cheaper) {
    const quota = exceeded(cheaper);
    reason = quota
      ? ` В тарифе «${cheaper.name}» лимит ${quota.unit} — ${cheaper.limits[quota.key]}.`
      : ` В тарифе «${cheaper.name}» нет выбранной функции.`;
  }
  return { plan: plans[index], reason };
}

function PlanComparison() {
  return (
    <details className="details">
      <summary>Сравнить возможности всех тарифов <Icon name="chev" /></summary>
      <div className="tablewrap" role="region" aria-label="Условия тарифов, можно прокрутить вправо" tabIndex={0}>
        <table id="compare">
          <thead>
            <tr>
              <th scope="col">Возможность</th>
              {plans.map((p) => <th key={p.id} scope="col">{p.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {comparison.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.link ? <a className="textlink" href={row.link}>{row.label}</a> : row.label}</th>
                {plans.map((p) => <td key={p.id}>{row.value(p)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Во всех планах можно <a className="textlink" href="/feature/course-settings">настраивать курсы</a>,{" "}
        добавлять готовые материалы, использовать <a className="textlink" href="/feature/course-store">магазин курсов</a>,{" "}
        работать с компаниями и журналами, оформлять <a className="textlink" href="/feature/documents">учебные документы</a>{" "}
        и готовить данные для ФИС ФРДО. Также есть <a className="textlink" href="/feature/document-checklist">чек-лист документов</a>,{" "}
        <a className="textlink" href="/feature/labor-safety">охрана труда</a>,{" "}
        <a className="textlink" href="/feature/video-id">видеоидентификация</a>,{" "}
        <a className="textlink" href="/feature/branding">брендирование</a>,{" "}
        <a className="textlink" href="/feature/ai-courses">ИИ-генерация и озвучка</a>. Для отдельных функций действуют свои условия и лимиты.
      </p>
      <p>В «Профессиональном» 3D-тренажёры оплачиваются отдельно. Объём и стоимость услуги ФИС ФРДО+ по выгрузке данных специалистом согласуются индивидуально.</p>
    </details>
  );
}

export function JourneyPricing() {
  const [yearly, setYearly] = useState(false);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(example);
  const match = open ? recommend(values) : null;

  return (
    <section className="block" id="pricing">
      <div className="wrap">
        <div className="eyebrow">Стоимость</div>
        <div className="pricingHead">
          <h2 className="font-display">Тарифы для центра</h2>
          <div className="period" aria-label="Период оплаты" role="group">
            <button type="button" id="monthly" aria-pressed={!yearly} onClick={() => setYearly(false)}>За месяц</button>
            <button type="button" id="yearly" aria-pressed={yearly} onClick={() => setYearly(true)}>
              За год <b>−{YEARLY_DISCOUNT * 100}%</b>
            </button>
          </div>
        </div>
        <details className="calc" id="calculator" onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary><span><Icon name="calc" /> Подобрать тариф по нагрузке</span><Icon name="chev" /></summary>
          <form
            id="choose"
            onSubmit={(event) => event.preventDefault()}
            onReset={(event) => { event.preventDefault(); setValues(example); }}
          >
            <div className="inputs">
              {quotas.map(({ id, label }) => (
                <label key={id}>
                  {label}
                  <input
                    type="number" id={id} min={0} max={maxCount} step={1} required
                    value={values[id]}
                    onChange={(event) => setValues({ ...values, [id]: event.target.value })}
                  />
                </label>
              ))}
              <label>
                Что ещё нужно
                <select id="needs" value={values.needs} onChange={(event) => setValues({ ...values, needs: event.target.value })}>
                  <option value="0">Только обучение</option>
                  {extras.map(({ label, key }, index) => <option value={index + 1} key={key}>{label}</option>)}
                </select>
              </label>
            </div>
            <div className="math">
              <div>
                <output id="result" aria-live="polite">
                  {match
                    ? `По этим параметрам подходит «${match.plan.name}» за ${price(match.plan, yearly)}${match.plan.price ? (yearly ? " в год." : " в месяц.") : "."}${match.reason}`
                    : "Укажите целые числа от 0 до 9 999 999."}
                </output>{" "}
                <a className="textlink" id="gotoMatch" hidden={!match} href={match ? `#plan-${match.plan.id}` : undefined}>К тарифу ↓</a>
              </div>
              <button type="reset">Вернуть пример</button>
            </div>
            <p className="small" style={{ marginTop: 8 }}>
              Для примера взяли учебный центр с {example.courses} курсами. Введите свои числа. Объём хранилища и платные услуги проверьте отдельно в сравнении.
            </p>
          </form>
        </details>
        <div className="plans" id="plans" aria-live="polite">
          {plans.map((plan) => {
            const selected = plan.id === match?.plan.id;
            return (
              <article key={plan.id} id={`plan-${plan.id}`} tabIndex={-1} className={selected ? "plan match" : "plan"}>
                {selected && <span className="flag">По вашим условиям</span>}
                <h3>{plan.name}</h3>
                <div className="small">{hints[plan.id] ?? plan.description}</div>
                <div className="money">
                  <span className="amount">{price(plan, yearly)}</span>
                  <span className="per">{plan.price ? (yearly ? "/ год" : "/ мес.") : ""}</span>
                </div>
                <ul className="limits">
                  {quotas.map(({ key, short }) => <li key={key}><span>{short}</span><b>{limit(plan.limits[key])}</b></li>)}
                </ul>
                <a
                  rel="noopener noreferrer" target="_blank" aria-label={`Выбрать тариф ${plan.name} на сайте`}
                  className="btn lite choice" href={`/register-organization?plan=${plan.id}`}
                >
                  {plan.price ? "Выбрать" : "Попробовать"} <Icon name="diagonal" />
                </a>
              </article>
            );
          })}
        </div>
        <p className="footnote">
          <strong>Как считать лимиты?</strong> Если в этом месяце один слушатель получил и завершил три курса, это одно место и три завершения. При оплате за год лимиты по-прежнему действуют на каждый месяц.
        </p>
        <PlanComparison />
        <details className="details">
          <summary>Кого учитывают в лимите слушателей? <Icon name="chev" /></summary>
          <p>{STUDENT_MONTHLY_QUOTA_DESCRIPTION} {STUDENT_RECORDS_STORAGE_DESCRIPTION}</p>
        </details>
        <details className="details">
          <summary>Как получить предложение для руководителя? <Icon name="chev" /></summary>
          <p>
            Откройте <a className="textlink" target="_blank" rel="noopener noreferrer" href="/proposal/platform">
              коммерческое предложение <Icon name="diagonal" />
            </a> и сохраните PDF для согласования. Отдельно можно обсудить <span id="boxed-version">установку на свой сервер</span> и <span id="website-development">разработку сайта центра</span>.
          </p>
        </details>
      </div>
    </section>
  );
}
