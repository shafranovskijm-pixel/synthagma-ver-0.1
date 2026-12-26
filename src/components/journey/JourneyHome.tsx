import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Footer } from "@/components/landing/Footer";
import { ScrollToTop } from "@/components/ui/ScrollToTop";
import { Icon, Icons } from "./Icons";
import { JourneyCount, JourneyDemo, useJourneyCatalog } from "./JourneyDemo";
import { JourneyPricing } from "./JourneyPricing";
import { JourneyFilm, type FilmControls } from "./JourneyFilm";
import "./journey.css";

function Header({ choose }: { choose: (chapter: number) => void }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);

  return (
    <header className="top" onKeyDown={event => {
      if (open && event.key === "Escape") {
        setOpen(false);
        menu.current?.focus();
      }
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <div className="wrap bar">
        <a className="brand font-display" href="#home" onClick={() => setOpen(false)}>
          <span className="mark" aria-hidden="true">Σ</span>СИНТАГМА
        </a>
        <a className="login" href="/login">Войти <Icon name="diagonal" /></a>
        <button ref={menu} id="toggle" aria-controls="nav" aria-label="Меню" aria-expanded={open}
          onClick={() => setOpen(!open)}><Icon name={open ? "cross" : "menu"} /></button>
        <nav className={open ? "open" : undefined} id="nav" aria-label="Разделы" onClick={() => setOpen(false)}>
          <a href="#steps" onClick={() => choose(0)}>Магазин</a>
          <a href="#steps" onClick={() => choose(1)}>Курс с ИИ</a>
          <a href="#vision">Развитие</a>
          <a href="#pricing">Тарифы</a>
          <Link className="mobile-register" to="/register-organization">Регистрация</Link>
        </nav>
      </div>
    </header>
  );
}

function RevisionStory() {
  const [updated, setUpdated] = useState(false);
  return (
    <section className="block story" id="vision">
      <div className="wrap">
        <div className="sectionTag">Куда развивается СИНТАГМА</div>
        <h2 className="font-display">Курс меняется.<br /><span>История остаётся.</span></h2>
        <div className="storyGrid">
          <div>
            <p>Программа обновилась, а&nbsp;слушатель уже сдаёт тест. Какие вопросы он увидит? И&nbsp;как через год узнать, по&nbsp;какой программе он получил документ?</p>
            <p>Мы хотим связать каждую редакцию курса с&nbsp;заданиями, ответами и&nbsp;документами выпускника. Тогда учебный центр сможет восстановить весь ход обучения.</p>
            <div className="road">
              <h3>В планах — ИИ-помощник методиста</h3>
              <p>Когда изменятся требования, помощник покажет источник и отметит уроки, тесты и документы, которые стоит пересмотреть. Методист решит, кому и с какой даты открыть новую версию.</p>
            </div>
          </div>
          <div className="try">
            <h3>Обновите тест во время попытки</h3>
            <div className="attempt"><div><b>Первая попытка</b><small>Слушатель уже отвечает</small></div><i>Версия 1</i></div>
            <div className="attempt"><div><b>Новая попытка</b><small>Если начать сейчас</small></div>
              <i id="rev" className={updated ? "new" : undefined}>{updated ? "Версия 2" : "Версия 1"}</i>
            </div>
            <p id="explain" role="status">{updated
              ? "Начатая попытка сохранит первые вопросы. Обновлённые появятся только при новой попытке."
              : "Пока все видят одни и те же вопросы. Внесите правку в учебный пример."}</p>
            <button className="btn" id="tryRev" onClick={() => setUpdated(!updated)}>
              {updated ? "Сбросить обновление" : <>Обновить вопросы <Icon name="right" /></>}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function JourneyHome() {
  const [chapter, choose] = useState(0);
  const catalog = useJourneyCatalog();
  const player = useRef<FilmControls>(null);
  const play = (seconds: number) => player.current?.play(seconds);

  useEffect(() => {
    // Preserve inbound anchors when the public route is loaded lazily.
    const anchor = window.location.hash.slice(1);
    const target = anchor && document.getElementById(anchor);
    if (target) {
      target.closest("details")?.setAttribute("open", "");
      target.scrollIntoView?.({ behavior: "instant" });
    }
  }, []);

  return (
    <>
      <div className="sj-home" id="home">
        <Icons />
        <Header choose={choose} />
        <main>
          <section className="hero" aria-labelledby="tit">
            <div className="intro wrap">
              <div className="kicker">Платформа для учебных центров</div>
              <h1 className="font-display" id="tit">От курса<br /><em>до выпуска.</em></h1>
              <p className="lede">
                <a href="#steps" onClick={() => choose(0)}>В магазине — <b><JourneyCount catalog={catalog} /></b> <Icon name="chev" /></a>
                <a href="#steps" onClick={() => choose(1)}>Составьте план курса с ИИ <b>за два нажатия</b> <Icon name="chev" /></a>
              </p>
              <div className="actions">
                <button className="btn play" aria-haspopup="dialog" onClick={() => play(0)}>
                  <Icon name="triangle" />Смотреть фильм <time dateTime="PT57S">00:57</time>
                </button>
                <a className="txt" href="https://app.prosintagma.ru/#demo" aria-label="Открыть демо" target="_blank" rel="noopener noreferrer">
                  <span className="long">Открыть демо</span><span className="short">Демо</span> <Icon name="diagonal" />
                </a>
              </div>
            </div>
            <div className="heroArt"><img src="/journey/sigma.png" width="1254" height="1254" alt="" /></div>
          </section>
          <div id="features" />
          <JourneyDemo catalog={catalog} chapter={chapter} onChapter={choose} onPlay={play} />
          <RevisionStory />
          <JourneyPricing />
          <section className="contact wrap">
            <div>
              <h2 className="font-display">Покажем на&nbsp;вашей программе</h2>
              <p>Разберём путь одной группы и&nbsp;покажем, как оформить нужные вашему центру документы.</p>
            </div>
            <Link className="btn" to="/demonstration">Запросить показ <Icon name="diagonal" /></Link>
          </section>
          <nav className="footer wrap" aria-label="Быстрые ссылки">
            <Link to="/register-organization">Регистрация организации</Link>
            <a href="#product">Возможности</a>
            <Link to="/rostechnadzor-courses#catalog">Магазин курсов</Link>
            <a href="#pricing">Тарифы</a>
            <Link id="mobile-app" to="/install">Приложение</Link>
            <Link to="/proposal/platform">Коммерческое предложение</Link>
            <Link to="/documents/paid-plan-offer">Оферта</Link>
          </nav>
        </main>
        <JourneyFilm ref={player} />
      </div>
      <Footer />
      <div className="hidden md:block"><ScrollToTop /></div>
    </>
  );
}
