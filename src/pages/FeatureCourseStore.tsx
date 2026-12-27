import { PublicHeader } from "@/components/journey/PublicHeader";
import { Link } from "react-router-dom";
import { PublicPageMetadata } from "@/components/PublicPageMetadata";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Store, Search, ShoppingCart, Users, BookOpen, Send, Star, BarChart3 } from "lucide-react";
import { motion } from "framer-motion";
import { Footer } from "@/components/landing/Footer";

const fadeUp = {
  hidden: { opacity: 0, y: 30 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6 } },
};

const stagger = {
  visible: { transition: { staggerChildren: 0.1 } },
};

const FeatureCourseStore = () => {
  return (
    <div className="sj-public min-h-screen bg-background">
      <PublicPageMetadata
        title="Магазин курсов для организаций и слушателей — СИНТАГМА"
        description="Магазин курсов СИНТАГМА: публикация и поиск курсов, заявки слушателей, настройка цен и управление размещёнными программами обучения."
        path="/feature/course-store"
      />
      <PublicHeader feature />

      {/* Hero */}
      <section className="sj-page-hero relative overflow-hidden">
        <div className="container mx-auto px-6 relative z-10">
          <motion.div initial="hidden" animate="visible" variants={stagger} className="max-w-4xl mx-auto text-center">
            <motion.div variants={fadeUp} className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-accent/10 border border-accent/20 mb-6">
              <Store className="w-4 h-4 text-accent" />
              <span className="text-sm font-medium text-accent">Магазин курсов</span>
            </motion.div>
            <motion.h1 variants={fadeUp} className="font-display text-4xl md:text-5xl font-medium mb-6 tracking-tight">
              Дополнительный канал продаж ваших курсов
            </motion.h1>
            <motion.p variants={fadeUp} className="text-lg text-muted-foreground max-w-2xl mx-auto">
              Опубликуйте программу в магазине. Слушатель сможет изучить описание курса и отправить заявку в ваш учебный центр.
            </motion.p>
          </motion.div>
        </div>
      </section>

      {/* Для кого */}
      <section className="py-16">
        <div className="container mx-auto px-6">
          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="max-w-4xl mx-auto">
            <motion.h2 variants={fadeUp} className="font-display text-3xl font-medium mb-8 text-center">Выгодно для всех участников</motion.h2>
            <motion.div variants={fadeUp} className="grid md:grid-cols-2 gap-6">
              <Card className="h-full border-accent/20 bg-card/80 backdrop-blur-sm">
                <CardContent className="p-8">
                  <div className="w-12 h-12 rounded-xl bg-accent/10 flex items-center justify-center mb-4">
                    <BookOpen className="w-6 h-6 text-accent" />
                  </div>
                  <h3 className="font-display text-xl font-medium mb-3">Для организаций</h3>
                  <p className="text-muted-foreground text-sm">
                    Укажите, чему научится слушатель, сколько длится обучение и на каких условиях можно записаться. Заявки поступят в кабинет организации.
                  </p>
                </CardContent>
              </Card>
              <Card className="h-full border-accent/20 bg-card/80 backdrop-blur-sm">
                <CardContent className="p-8">
                  <div className="w-12 h-12 rounded-xl bg-accent/10 flex items-center justify-center mb-4">
                    <Users className="w-6 h-6 text-accent" />
                  </div>
                  <h3 className="font-display text-xl font-medium mb-3">Для слушателей</h3>
                  <p className="text-muted-foreground text-sm">
                    Откройте для себя курсы на разные темы от проверенных учебных организаций. Больше вариантов обучения — больше возможностей для профессионального роста.
                  </p>
                </CardContent>
              </Card>
            </motion.div>
          </motion.div>
        </div>
      </section>

      {/* Возможности */}
      <section className="py-16 bg-secondary/30">
        <div className="container mx-auto px-6">
          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="max-w-4xl mx-auto">
            <motion.h2 variants={fadeUp} className="font-display text-3xl font-medium mb-4 text-center">Как это работает</motion.h2>
            <motion.p variants={fadeUp} className="text-muted-foreground text-center mb-10 max-w-2xl mx-auto">
              Простой путь от публикации до продажи
            </motion.p>
            <motion.div variants={fadeUp} className="grid sm:grid-cols-2 gap-4">
              {[
                { icon: BookOpen, text: "Учебный центр выбирает курс для публикации и заполняет карточку" },
                { icon: Search, text: "Слушатели находят курс по нужной теме и отправляют заявку" },
                { icon: Send, text: "Организация получает уведомление и обрабатывает заявку" },
                { icon: Star, text: "Гибкие цены — разные тарифы для организаций и частных слушателей" },
                { icon: BarChart3, text: "Аналитика продаж — отслеживайте спрос и доход" },
                { icon: Store, text: "Полный контроль — публикуйте, редактируйте, снимайте с продажи в любой момент" },
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-3 p-4 rounded-xl bg-card/80 backdrop-blur-sm border border-border/50">
                  <div className="w-8 h-8 rounded-lg bg-accent/10 flex items-center justify-center shrink-0 mt-0.5">
                    <item.icon className="w-4 h-4 text-accent" />
                  </div>
                  <p className="text-sm text-foreground/80">{item.text}</p>
                </div>
              ))}
            </motion.div>
          </motion.div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20">
        <div className="container mx-auto px-6 text-center">
          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger}>
            <motion.h2 variants={fadeUp} className="font-display text-3xl font-medium mb-4">
              Расширьте аудиторию ваших курсов
            </motion.h2>
            <motion.p variants={fadeUp} className="text-muted-foreground mb-8 max-w-xl mx-auto">
              Начните с карточки первого курса
            </motion.p>
            <motion.div variants={fadeUp}>
              <Button asChild size="lg" className="btn-accent px-8"><Link to="/register-organization">
                  Попробовать бесплатно
                </Link></Button>
            </motion.div>
          </motion.div>
        </div>
      </section>

      <Footer />
    </div>
  );
};

export default FeatureCourseStore;
