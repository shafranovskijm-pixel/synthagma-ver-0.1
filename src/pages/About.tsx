import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Building2, Mail, Phone, MapPin, FileText, Shield, Users, Target, Lightbulb, Award } from "lucide-react";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { Footer } from "@/components/landing/Footer";
import { PLATFORM_CONTACTS } from "../../supabase/functions/_shared/platform-support-contacts";
import requisitesBg from "/images/about/requisites-bg.jpg";

const About = () => {
  return (
    <div className="sj-public min-h-screen bg-background">
      <Helmet>
        <title>О платформе СИНТАГМА — СДО нового поколения</title>
        <meta name="description" content="Узнайте больше о платформе СИНТАГМА: история создания, команда разработчиков, преимущества для образовательных организаций." />
        <meta name="keywords" content="о нас, СИНТАГМА, образовательная платформа, команда разработчиков" />
        <link rel="canonical" href="https://xn--80aaiswd0ak.xn--p1ai/about" />
        <meta property="og:title" content="О платформе СИНТАГМА — СДО нового поколения" />
        <meta property="og:description" content="Узнайте больше о платформе СИНТАГМА: история создания, команда разработчиков, преимущества для образовательных организаций." />
        <meta property="og:url" content="https://xn--80aaiswd0ak.xn--p1ai/about" />
        <meta property="og:image" content="https://xn--80aaiswd0ak.xn--p1ai/og-registration-organization.jpg" />
      </Helmet>
      <LandingHeader />

      <section className="sj-page-hero relative overflow-hidden">
        <div className="container mx-auto px-6 relative z-10">
          <div className="max-w-4xl mx-auto text-center">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 border border-white/20 mb-6">
              <Building2 className="w-4 h-4 text-white/80" />
              <span className="text-sm font-medium text-white/80">О компании</span>
            </div>
            <h1 className="font-display text-4xl md:text-5xl font-bold mb-6 text-white">
              СИНТАГМА для <span className="sj-accent">учебных центров</span>
            </h1>
            <p className="text-xl text-white/70 max-w-2xl mx-auto">
              Помогаем запустить обучение по готовой программе или создать новый курс с ИИ, зачислить слушателей и подготовить документы группы.
            </p>
          </div>
        </div>
      </section>

      <section className="sj-directory sj-values" aria-label="Как устроена работа">
        <ul>
          <li><div>
            <Target size={23} aria-hidden />
            <div><h3>Готовые программы</h3><p>Учебный центр может взять курс в магазине, проверить материалы и адаптировать их под задачу заказчика.</p></div>
          </div></li>
          <li><div>
            <Lightbulb size={23} aria-hidden />
            <div><h3>Курс с ИИ</h3><p>ИИ помогает собрать план, уроки и вопросы для тестов. Методист проверяет материал перед публикацией.</p></div>
          </div></li>
          <li><div>
            <Shield size={23} aria-hidden />
            <div><h3>Документы</h3><p>СИНТАГМА помогает подготовить документы группы и данные для ФИС ФРДО. Соответствие процессов требованиям законодательства обеспечивает образовательная организация.</p></div>
          </div></li>
        </ul>
      </section>

      {/* What We Do */}
      <section className="py-16 bg-muted/30">
        <div className="container mx-auto px-6">
          <div className="max-w-4xl mx-auto">
            <h2 className="font-display text-3xl font-bold text-center mb-12">Что мы делаем</h2>
            <div className="grid md:grid-cols-2 gap-8">
              <div className="space-y-6">
                <div className="flex gap-4">
                  <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <FileText className="w-5 h-5 text-primary" />
                  </div>
                  <div>
                    <h3 className="font-semibold mb-1">Система дистанционного обучения</h3>
                    <p className="text-muted-foreground text-sm">
                      Современный редактор курсов с ИИ-ассистентом, автоматическое тестирование и отслеживание прогресса учеников.
                    </p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <Users className="w-5 h-5 text-primary" />
                  </div>
                  <div>
                    <h3 className="font-semibold mb-1">Управление учениками</h3>
                    <p className="text-muted-foreground text-sm">
                      Удобный импорт, автоматическая рассылка учётных данных и сбор документов через платформу.
                    </p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <Award className="w-5 h-5 text-primary" />
                  </div>
                  <div>
                    <h3 className="font-semibold mb-1">Документооборот</h3>
                    <p className="text-muted-foreground text-sm">
                      Автоматическое создание договоров, счетов, актов, приказов и журналов учёта.
                    </p>
                  </div>
                </div>
              </div>
              <div className="space-y-6">
                <div className="flex gap-4">
                  <div className="w-10 h-10 rounded-lg bg-accent/10 flex items-center justify-center flex-shrink-0">
                    <Building2 className="w-5 h-5 text-accent" />
                  </div>
                  <div>
                    <h3 className="font-semibold mb-1">Работа с компаниями</h3>
                    <p className="text-muted-foreground text-sm">
                      Привязка групп учеников к организациям, хранение договоров, счетов и актов.
                    </p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="w-10 h-10 rounded-lg bg-accent/10 flex items-center justify-center flex-shrink-0">
                    <Shield className="w-5 h-5 text-accent" />
                  </div>
                  <div>
                    <h3 className="font-semibold mb-1">Интеграция с ФРДО</h3>
                    <p className="text-muted-foreground text-sm">
                      Автоматическое заполнение данных для передачи в Федеральный реестр документов об образовании.
                    </p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="w-10 h-10 rounded-lg bg-accent/10 flex items-center justify-center flex-shrink-0">
                    <Lightbulb className="w-5 h-5 text-accent" />
                  </div>
                  <div>
                    <h3 className="font-semibold mb-1">ИИ-ассистент</h3>
                    <p className="text-muted-foreground text-sm">
                      Консультирование учеников, озвучивание лекций и помощь в создании учебного контента.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Legal Info */}
      <section className="py-16 relative overflow-hidden">
        <div className="absolute inset-0 z-0">
          <img src={requisitesBg} alt="" className="w-full h-full object-cover opacity-20 dark:opacity-15" loading="lazy" />
          <div className="absolute inset-0 bg-background/90" />
        </div>
        <div className="container mx-auto px-6 relative z-10">
          <div className="max-w-2xl mx-auto">
            <h2 className="font-display text-3xl font-bold text-center mb-12">Реквизиты</h2>
            <Card>
              <CardContent className="p-8">
                <div className="space-y-6">
                  <div className="flex items-start gap-4">
                    <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <Building2 className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground mb-1">Наименование</p>
                      <p className="font-semibold">ИП Шафрановский Максим Михайлович</p>
                    </div>
                  </div>

                  <div className="grid md:grid-cols-2 gap-6">
                    <div>
                      <p className="text-sm text-muted-foreground mb-1">ОГРНИП</p>
                      <p className="font-mono">324253600042754</p>
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground mb-1">ИНН</p>
                      <p className="font-mono">253615392404</p>
                    </div>
                  </div>

                  <div>
                    <p className="text-sm text-muted-foreground mb-1">Дата регистрации</p>
                    <p>08 мая 2024 г.</p>
                  </div>

                  <div>
                    <p className="text-sm text-muted-foreground mb-1">Основной вид деятельности</p>
                    <p className="text-sm">63.11 — Деятельность по обработке данных, предоставление услуг по размещению информации и связанная с этим деятельность</p>
                  </div>

                  <div className="pt-4 border-t border-border space-y-4">
                    <div className="flex items-center gap-3">
                      <Mail className="w-5 h-5 text-muted-foreground" />
                      <a href={`mailto:${PLATFORM_CONTACTS.ownerEmail}`} className="text-primary hover:underline">
                        {PLATFORM_CONTACTS.ownerEmail}
                      </a>
                    </div>
                    <div className="flex items-center gap-3">
                      <Phone className="w-5 h-5 text-muted-foreground" />
                      <a href={PLATFORM_CONTACTS.primaryPhone.href} className="text-primary hover:underline">
                        {PLATFORM_CONTACTS.primaryPhone.internationalDisplay}
                      </a>
                    </div>
                    <div className="flex items-center gap-3">
                      <MapPin className="w-5 h-5 text-muted-foreground" />
                      <span className="text-muted-foreground">Приморский край, г. Владивосток</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 bg-gradient-to-br from-primary/10 via-accent/5 to-primary/10">
        <div className="container mx-auto px-6 text-center">
          <h2 className="font-display text-3xl font-bold mb-4">Готовы начать?</h2>
          <p className="text-muted-foreground mb-8 max-w-xl mx-auto">
            Выберите готовую программу или соберите первый курс для своей группы.
          </p>
          <div className="flex flex-col items-center justify-center gap-4 md:flex-row md:flex-wrap">
            <Button asChild className="btn-gradient h-auto min-h-12 w-full max-w-full whitespace-normal rounded-xl px-4 py-3 text-base md:w-auto md:px-8 md:text-lg">
              <Link to="/register-organization">Зарегистрировать организацию</Link>
            </Button>
            <Button asChild variant="outline" className="h-auto min-h-12 w-full max-w-full whitespace-normal rounded-xl px-4 py-3 text-base md:w-auto md:px-8 md:text-lg">
              <Link to="/">Подробнее о платформе</Link>
            </Button>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
};

export default About;
