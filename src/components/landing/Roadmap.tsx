import { ArrowUpRight, BookOpen, FileCheck2, Users } from "lucide-react";
import { Link } from "react-router-dom";

const focus = [
  {
    title: "Быстрее подготовить курс",
    text: "Дать методисту выбор между готовой программой из магазина и собственным курсом. Упростить проверку материалов и заданий, которые помог составить ИИ.",
    icon: BookOpen,
    to: "/feature/ai-courses",
    label: "Как создают курсы",
  },
  {
    title: "Довести группу до выпуска",
    text: "Помочь центру заметить, если слушатель не смог войти или остановился на первом уроке. Сохранить его работу при обновлениях платформы.",
    icon: Users,
    to: "/help",
    label: "Помощь со входом и обучением",
  },
  {
    title: "Упростить работу с документами",
    text: "Сократить повторный ввод данных в договорах, приказах и документах об обучении. Помочь проверить сведения перед выгрузкой в ФИС ФРДО.",
    icon: FileCheck2,
    to: "/feature/documents",
    label: "Что умеет документооборот",
  },
];

export function Roadmap() {
  return (
    <div id="roadmap">
      <section className="sj-page-hero px-5 text-center">
        <h1 className="font-display mb-6">Дорожная <span className="sj-accent">карта</span></h1>
        <p className="mx-auto max-w-2xl">Как мы развиваем СИНТАГМУ для учебных центров. Важнее всего путь от подготовки нового курса до выдачи документов группе.</p>
        <Link className="inline-flex items-center gap-2 mt-7 text-cyan-200 hover:underline" to="/whats-new">
          Что уже вышло <ArrowUpRight aria-hidden size={17} />
        </Link>
      </section>
      <section className="max-w-5xl mx-auto py-12 md:py-20 px-5 md:px-10" aria-labelledby="roadmap-focus">
        <h2 className="font-display text-3xl md:text-4xl mb-7" id="roadmap-focus">Над чем работаем</h2>
        <ul className="divide-y divide-border border-y">
          {focus.map(({ title, text, to, label, icon: Icon }) => (
            <li className="grid gap-3 sm:grid-cols-[40px_1fr] py-7" key={to}>
              <Icon size={25} className="mt-1 text-primary" aria-hidden />
              <div>
                <h3 className="text-xl font-semibold">{title}</h3>
                <p className="max-w-2xl text-muted-foreground mt-2 leading-relaxed">{text}</p>
                <Link to={to} className="inline-flex items-center gap-1 mt-4 text-sm font-semibold hover:underline">
                  {label} <ArrowUpRight aria-hidden size={16} />
                </Link>
              </div>
            </li>
          ))}
        </ul>
        <details className="my-8">
          <summary className="cursor-pointer font-semibold">Другие направления развития</summary>
          <p className="max-w-2xl text-muted-foreground mt-4 leading-relaxed">
            Рассматриваем вход через Госуслуги, электронную подпись,
            отчёты для руководителя, инструменты для автошкол и медицинского образования,
            интеграции с CRM. Сроки по этим направлениям уточняются.
          </p>
        </details>
        <Link to="/help?chat=support" className="inline-flex items-center gap-2 rounded-full bg-foreground text-background font-semibold px-5 py-3 text-sm">
          Предложить улучшение <ArrowUpRight aria-hidden size={16} />
        </Link>
      </section>
    </div>
  );
}
