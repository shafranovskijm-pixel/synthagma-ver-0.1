import { FormEvent, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { ArrowUpRight, Check, CheckCircle2, Copy, GraduationCap, LoaderCircle, Printer, Search, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  courseOfferUrl, loadPublicCourseOffer, quoteContact, submitCourseQuote,
  type OfferedProgram, type PublicCourseOffer as Offer,
} from "@/api/courseOffers";

export default function PublicCourseOffer() {
  const { slug = "" } = useParams<{ slug: string }>();
  return <OfferPage key={slug} slug={slug} />;
}

function CoverArt() {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute right-0 top-0 hidden h-full w-[40%] md:block print:hidden"
      viewBox="0 0 440 284" fill="none" preserveAspectRatio="xMaxYMid meet">
      <g stroke="#a5bfff" strokeOpacity=".2">
        {[90, 116, 142, 168, 194, 220].map(r => <circle key={r} cx="302" cy="158" r={r} />)}
        <path d="M12 238 437 40M222 0v284M384 0v284M0 158h440" strokeDasharray="3 6" />
      </g>
      <g transform="translate(95 89) rotate(-12)">
        <rect x="35" y="19" width="178" height="153" rx="14" fill="#4662ad" stroke="#85a8ec" />
        <rect x="19" y="9" width="178" height="153" rx="14" fill="#b7cfff" stroke="#d7e4ff" />
        <rect width="178" height="153" rx="14" fill="#f1f6ff" />
        <path d="M22 53h104M22 65h81" stroke="#253b72" strokeWidth="7" strokeLinecap="round" />
        <path d="M22 90h127M22 100h94M22 110h114" stroke="#b1c2e7" strokeWidth="4" strokeLinecap="round" />
        <circle cx="26" cy="25" r="8" fill="#4164c2" />
        <path d="M43 25h36" stroke="#8ca7e3" strokeWidth="4" strokeLinecap="round" />
      </g>
      <circle cx="307" cy="178" r="39" fill="#bdf4df" />
      <path d="m284 173 23-11 23 11-23 11-23-11Zm8 5v12q15 10 30 0v-12m8-5v16"
        stroke="#123767" strokeWidth="3.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function OfferPage({ slug }: { slug: string }) {
  const [data, setData] = useState<Offer | null>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<OfferedProgram | null>(null);
  const [copy, setCopy] = useState<"ready" | "done" | "manual">("ready");

  useEffect(() => {
    let live = true;
    setError(false);
    setData(undefined);
    loadPublicCourseOffer(slug).then(value => {
      if (live) setData(value);
    }).catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [slug, retry]);

  const url = courseOfferUrl(slug);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopy("done");
    } catch { setCopy("manual"); }
  };
  const term = query.trim().toLocaleLowerCase("ru");
  const courses = data?.courses.filter(c =>
    [c.title, c.description].some(text => text?.toLocaleLowerCase("ru").includes(term))) || [];

  return (
    <div className="min-h-screen bg-[#f4f6fb] text-[#18294b] selection:bg-[#c3e5ff] print:bg-white">
      <Helmet>
        <title>{data ? data.name + " · Коммерческое предложение" : "Коммерческое предложение"}</title>
        <meta name="robots" content="noindex,nofollow" />
      </Helmet>
      {!data || !data.courses.length ? (
        <main className="grid min-h-[65vh] place-content-center gap-4 px-6 text-center">
          {error ? <>
            <h1 role="alert" className="text-2xl font-semibold">Не удалось загрузить предложение</h1>
            <Button className="mx-auto" onClick={() => setRetry(n => n + 1)}>Попробовать снова</Button>
          </> : data === undefined
            ? <div role="status" className="flex gap-2"><LoaderCircle className="animate-spin" /> Загружаем программы…</div>
            : <>
              <h1 className="text-2xl font-semibold">Предложение недоступно</h1>
              <p>Уточните актуальную ссылку у учебного центра.</p>
            </>}
        </main>
      ) : (
        <main className="mx-auto max-w-[1120px] px-4 pb-16 sm:px-8 print:px-0">
          <header className="flex items-center justify-between gap-4 py-5 sm:py-7">
            <div className="flex min-w-0 items-center gap-3">
              {data.logo_url && /^https:\/\/[^?#\s]+$/.test(data.logo_url)
                ? <img src={data.logo_url} className="h-11 w-11 rounded-xl bg-white object-contain" alt="" referrerPolicy="no-referrer" />
                : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#183469] text-white"><GraduationCap /></span>}
              <div>
                <p className="text-xs text-[#566582]">Учебный центр</p>
                <p className="break-words text-lg font-bold leading-tight">{data.name}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 print:hidden">
              <Button variant="outline" onClick={copyLink} className="rounded-xl border-[#d4ddec] bg-white px-3 text-[#233967] hover:bg-[#e3ebfa] hover:text-[#152752]" aria-label="Скопировать ссылку">
                {copy === "done" ? <Check /> : <Copy />}<span className="hidden sm:inline">{copy === "done" ? "Скопировано" : "Скопировать ссылку"}</span>
              </Button>
              <Button variant="outline" className="rounded-xl border-[#d4ddec] bg-white px-3 text-[#233967] hover:bg-[#e3ebfa] hover:text-[#152752]" aria-label="Распечатать" onClick={() => window.print()}><Printer /></Button>
            </div>
          </header>
          {copy === "manual" && <input aria-label="Ссылка на предложение" className="mb-3 w-full rounded-lg border p-2 text-sm print:hidden" readOnly value={url} onFocus={e => e.target.select()} />}
          <section className="relative overflow-hidden rounded-[26px] bg-[#152f60] px-6 py-8 text-white sm:px-11 sm:py-10 print:bg-white print:p-0 print:text-black">
            <CoverArt />
            <div className="relative md:max-w-[62%] print:max-w-none">
              <p className="mb-4 text-xs font-semibold uppercase tracking-[.13em] text-[#bdf4df] print:text-black">Коммерческое предложение</p>
              <h1 className="text-[32px] font-semibold leading-[1.06] tracking-[-.035em] sm:text-5xl print:text-3xl">Обучение для вашей команды</h1>
              <p className="mt-4 max-w-[30rem] text-base leading-relaxed text-[#dce6fb] print:text-black">Выберите программу и укажите количество слушателей. Центр получит запрос на расчёт стоимости для вашей группы.</p>
            </div>
          </section>
          <div className="mb-5 mt-8 flex flex-wrap items-center justify-between gap-4">
            <h2 className="flex items-center gap-3 text-2xl font-semibold tracking-tight">Программы обучения
              <span aria-live="polite" className="rounded-full bg-[#e1e9fb] px-3 py-1 text-sm text-[#284879]">{courses.length}</span>
            </h2>
            {data.courses.length > 3 &&
              <div className="relative w-full sm:w-72 print:hidden">
                <Search aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-slate-500" />
                <input type="search" aria-label="Поиск по программам" className="h-10 w-full rounded-xl border border-[#d4ddec] bg-white pl-10 pr-3 text-sm outline-offset-2" value={query} onChange={e => setQuery(e.target.value)} placeholder="Найти программу" />
              </div>}
          </div>
          {courses.length === 0 && <div className="rounded-2xl bg-white p-8 text-center">
            <p>По вашему запросу программ нет.</p>
            <Button variant="link" onClick={() => setQuery("")}><X />Сбросить поиск</Button>
          </div>}
          <ol className="divide-y divide-[#e0e6f1] overflow-hidden rounded-2xl border border-[#e0e6f1] bg-white">
            {courses.map((course, i) => (
              <li key={course.id} className="flex break-inside-avoid flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-7 print:p-3">
                <span aria-hidden="true" className="hidden text-lg tabular-nums text-[#59719c] md:block">{String(i + 1).padStart(2, "0")}</span>
                <div className="min-w-0 flex-1 break-words">
                  <h3 className="text-lg font-semibold leading-snug">{course.title}</h3>
                  {course.duration && <p className="mt-1 text-sm text-[#486289]">{course.duration}</p>}
                  {course.description && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-[#586784]">{course.description}</p>}
                </div>
                <Button className="h-11 shrink-0 rounded-xl bg-[#264fc4] px-5 font-medium text-white hover:bg-[#193c9f] print:hidden" onClick={() => setSelected(course)}>
                  Запросить стоимость <ArrowUpRight aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ol>
          <footer className="mt-6 break-words text-sm text-[#556784]">
            <span className="hidden print:inline">Запросить стоимость обучения — {url}</span>
            <span className="print:hidden">Запрос расчёта не обязывает к оплате и не зачисляет на обучение.</span>
          </footer>
          {selected && <QuoteDialog key={selected.id} offer={data} course={selected} onClose={() => setSelected(null)} />}
        </main>
      )}
    </div>
  );
}

function QuoteDialog({ offer, course, onClose }: { offer: Offer; course: OfferedProgram; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  const inFlight = useRef(false);
  const last = useRef<{ key: string; id: string }>();

  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (inFlight.current || sent) return;
    const form = new FormData(e.currentTarget);
    const parsed = quoteContact.safeParse({
      name: form.get("name"), email: form.get("email"),
      people: Number(form.get("people")), consent: form.has("consent"),
    });
    if (!parsed.success) {
      setMessage("Проверьте имя, электронную почту, количество слушателей и согласие на обработку данных.");
      return;
    }
    const key = JSON.stringify(parsed.data);
    if (last.current?.key !== key) last.current = { key, id: crypto.randomUUID() };
    setMessage("");
    setBusy(true);
    inFlight.current = true;
    try {
      await submitCourseQuote(offer.public_slug, course.id, offer.revision, last.current.id, parsed.data);
      setSent(true);
    } catch (err) {
      setMessage(err instanceof Error && /^(Не удалось|Сервер |Программа |Подборка |Слишком |Проверьте )/.test(err.message)
        ? err.message : "Не удалось подтвердить отправку. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl sm:rounded-2xl">
        {sent ? <>
          <CheckCircle2 className="h-10 w-10 text-emerald-600" />
          <DialogTitle>Запрос отправлен</DialogTitle>
          <DialogDescription>{offer.name} получил запрос на расчёт по программе «{course.title}». Вы указали электронную почту для ответа.</DialogDescription>
          <Button type="button" onClick={onClose}>Вернуться к программам</Button>
        </> : <>
          <DialogTitle className="pr-6 text-xl">Запросить стоимость</DialogTitle>
          <DialogDescription className="break-words">{offer.name} · {course.title}</DialogDescription>
          <form onSubmit={send} className="space-y-4">
            <fieldset className="space-y-4" disabled={busy}>
              <label className="block space-y-1 text-sm font-medium">
                <span>Количество слушателей</span>
                <Input type="number" min="1" max="10000" step="1" name="people" required defaultValue="1" inputMode="numeric" />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>Ваше имя</span>
                <Input name="name" required autoComplete="name" minLength={2} maxLength={100} />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>Электронная почта</span>
                <Input type="email" required autoComplete="email" name="email" maxLength={200} />
              </label>
              <label className="flex items-start gap-3 text-sm leading-5">
                <input type="checkbox" required name="consent" className="mt-1 h-4 w-4 shrink-0 accent-[#264fc4]" />
                <span>Соглашаюсь на передачу данных в {offer.name} для расчёта стоимости и на их <a href="/documents/personal-data-policy" target="_blank" rel="noopener noreferrer" className="underline">обработку</a>.</span>
              </label>
            </fieldset>
            {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
            <Button type="submit" className="h-11 w-full rounded-xl bg-[#264fc4] text-white hover:bg-[#193c9f]" disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" />}{busy ? "Отправляем…" : "Отправить запрос"}
            </Button>
          </form>
        </>}
      </DialogContent>
    </Dialog>
  );
}
