import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { JourneyFooter } from "./JourneyFooter";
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
          <a href="#vision">Документы</a>
          <a href="#pricing">Тарифы</a>
          <Link className="mobile-register" to="/register-organization">Регистрация</Link>
        </nav>
      </div>
    </header>
  );
}

function ProgramDocuments({ showExample }: { showExample: () => void }) {
  return (
    <section className="block story" id="vision" aria-labelledby="program-title">
      <div className="wrap">
        <div className="sectionTag">Документы учебного центра</div>
        <h2 className="font-display" id="program-title">От программы<br /><span>до выпуска.</span></h2>
        <div className="storyGrid">
          <div className="programIntro">
            <p>Соберите документы слушателей по&nbsp;чек-листу. Подготовьте договоры и&nbsp;приказы, проверьте данные для ФИС ФРДО.</p>
            <p>Загрузите свою образовательную программу или закажите её разработку отдельно, с&nbsp;учётом требований к&nbsp;вашему виду обучения. Ваш центр проверяет и&nbsp;утверждает программу.</p>
            <a className="documentLink" href="#steps" onClick={showExample}>
              Посмотреть образец свидетельства <Icon name="right" />
            </a>
          </div>
          <div className="groupFolder">
            <h3>Папка группы</h3>
            <details open>
              <summary><span><b>01</b>Программа обучения</span><Icon name="chev" /></summary>
              <p>Сверьте название, часы, форму обучения и&nbsp;условия аттестации. Закрепите за&nbsp;группой утверждённую версию программы.</p>
            </details>
            <details>
              <summary><span><b>02</b>Зачисление</span><Icon name="chev" /></summary>
              <p>Подготовьте договор и&nbsp;проект приказа о&nbsp;зачислении. Сверьте список слушателей и&nbsp;даты обучения.</p>
            </details>
            <details>
              <summary><span><b>03</b>Аттестация и выпуск</span><Icon name="chev" /></summary>
              <p>Сверьте результаты аттестации с&nbsp;итоговой ведомостью. Подготовьте приказ о&nbsp;завершении обучения и&nbsp;внесите сведения о&nbsp;выданных документах в&nbsp;книгу регистрации.</p>
            </details>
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
              <h1 className="font-display" id="tit">Запустите курс<br /><em>быстрее.</em></h1>
              <p className="lede">
                <a href="#steps" onClick={() => choose(1)}>Составьте план курса с ИИ <b>за два нажатия</b> <Icon name="chev" /></a>
                <a href="#steps" onClick={() => choose(0)}>В магазине — <b><JourneyCount catalog={catalog} /></b> <Icon name="chev" /></a>
                <a href="#vision">Оформите <b>программу и документы группы</b> <Icon name="chev" /></a>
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
          <ProgramDocuments showExample={() => choose(4)} />
          <JourneyPricing />
          <section className="contact wrap">
            <div>
              <h2 className="font-display">Покажем на&nbsp;вашей<br /><span>программе.</span></h2>
              <p>Пройдём с вами весь путь группы от&nbsp;зачисления до&nbsp;выдачи документов.</p>
              <Link className="btn" to="/demonstration">Запросить показ <Icon name="diagonal" /></Link>
            </div>
            <img src="/journey/sigma.png" width="1254" height="1254" alt="" loading="lazy" />
          </section>
        </main>
        <JourneyFilm ref={player} />
        <JourneyFooter />
      </div>
      <div className="hidden md:block"><ScrollToTop /></div>
    </>
  );
}
