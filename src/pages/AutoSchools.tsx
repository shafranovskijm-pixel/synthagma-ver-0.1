import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ArrowRight, CalendarDays, Users, Wallet } from 'lucide-react';
import { PublicHeader } from "@/components/journey/PublicHeader";
import { Footer } from "@/components/landing/Footer";
const seoTitle = 'Программа для автошколы: ученики и расписание вождения — СИНТАГМА';
const seoDescription = 'Модуль автошкол СИНТАГМА (Beta): ученики и группы, расписание вождения, фактические часы практики и ручной учёт оплат в общем кабинете.';
const canonicalUrl = 'https://xn--80aaiswd0ak.xn--p1ai/auto-schools';

const features = [
  { icon: Users, name: "Ученики и группы", description: "Программа, инструктор и фактические часы в карточке ученика." },
  { icon: CalendarDays, name: "Занятия и практика", description: "Запись, перенос и подтверждение занятия с учётом часового пояса школы." },
  { icon: Wallet, name: "Ручной учёт", description: "Начисления, оплаты и исправления с сохранением истории." },
];

export default function AutoSchools() {
  return (
    <div className="sj-public">
      <Helmet>
          <title>{seoTitle}</title>
          <meta name="description" content={seoDescription} />
          <link rel="canonical" href={canonicalUrl} />
          <meta property="og:type" content="website" />
          <meta property="og:title" content={seoTitle} />
          <meta property="og:description" content={seoDescription} />
          <meta property="og:url" content={canonicalUrl} />
          <meta name="twitter:title" content={seoTitle} />
          <meta name="twitter:description" content={seoDescription} />
        </Helmet>
      <PublicHeader />
      <main>
        <section className="sj-page-hero px-5 text-center">
          <p className="sj-caption">Автошколы · Beta</p>
          <h1>Ученики и вождение <br className="hidden sm:block" /><span className="sj-accent">по расписанию</span></h1>
          <p className="mx-auto mt-6 max-w-2xl">Планируйте занятия, отмечайте часы практики и ведите учёт оплат. Вход по учётной записи СИНТАГМЫ. Обычный кабинет слушателя сохраняется.</p>
          <div className="sj-hero-links">
            <Link to="/login?next=%2Forganization%2Fdriving-school">Войти как организация <ArrowRight className="ml-2" size={17} aria-hidden /></Link>
            <Link to="/register-organization?module=driving-school">Зарегистрировать организацию</Link>
          </div>
          <Link className="mt-7 inline-block text-sm text-cyan-200 underline-offset-4 hover:underline" to="/driving-school">Кабинет ученика или инструктора</Link>
        </section>
        <section className="sj-directory">
          <h2 className="font-display">Как подключить автошколу</h2>
          <p className="my-6 max-w-3xl text-muted-foreground">Владелец отдельно подключает модуль в своей организации и задаёт часовой пояс школы. Ученики и инструкторы входят после привязки к школе. Регистрация в СИНТАГМЕ сама по себе модуль не включает.</p>
          <ul>{features.map(({ icon: Glyph, name, description }) => (
            <li key={name}><div><Glyph size={22} aria-hidden /><div><h3>{name}</h3><p>{description}</p></div></div></li>
          ))}</ul>
          <p className="mt-7 max-w-3xl text-sm text-muted-foreground">Модуль работает в режиме Beta. Документы пока имеют статус черновиков до утверждения вашей автошколой. Материалы и программу задаёт школа. Модуль не выдаёт квалификацию. Банковская интеграция, официальный банк ПДД и передача сведений в государственные системы не заявлены.</p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
