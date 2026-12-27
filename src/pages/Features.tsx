import { Helmet } from "react-helmet-async";
import { Link } from "react-router-dom";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { Features as LandingFeatures } from "@/components/landing/Features";
import { PricingPlans } from "@/components/landing/PricingPlans";
import { Footer } from "@/components/landing/Footer";

export default function Features() {
  return (
    <div className="sj-public min-h-screen bg-background">
      <Helmet>
        <title>Возможности и тарифы СИНТАГМА</title>
        <meta
          name="description"
          content="Актуальные возможности, тарифы и лимиты СИНТАГМА для учебных центров и образовательных организаций."
        />
        <link rel="canonical" href="https://xn--80aaiswd0ak.xn--p1ai/features" />
        <meta property="og:url" content="https://xn--80aaiswd0ak.xn--p1ai/features" />
      </Helmet>

      <LandingHeader />
      <main className="sj-features">
        <section className="sj-page-hero text-center px-5">
          <p className="sj-caption">Возможности и тарифы</p>
          <h1>От создания курса <br className="hidden sm:block" /><span className="sj-accent">до выдачи документов</span></h1>
          <p className="mx-auto mt-6 max-w-2xl">Выберите готовую программу или создайте курс с ИИ. Сравните тарифы по числу слушателей, объёму хранилища и доступным инструментам.</p>
          <div className="sj-hero-links">
            <a href="#pricing">Сравнить тарифы</a>
            <Link to="/rostechnadzor-courses#catalog">Магазин курсов</Link>
          </div>
          <p className="sj-beta">Функции с пометкой Beta проходят проверку.</p>
        </section>

        <LandingFeatures overview />
        <PricingPlans />
      </main>
      <Footer />
    </div>
  );
}
