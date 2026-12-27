import { useLocation } from "react-router-dom";
import { useEffect } from "react";
import { Helmet } from "react-helmet-async";
import { PublicHeader } from "@/components/journey/PublicHeader";
import { Footer } from "@/components/landing/Footer";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="sj-public flex min-h-screen flex-col">
      <PublicHeader />
      <Helmet>
        <title>Страница не найдена — СИНТАГМА</title>
        <meta name="robots" content="noindex, follow" />
      </Helmet>
      <main className="sj-page-hero flex flex-1 items-center justify-center px-6 text-center">
        <div>
          <h1 className="sj-accent">404</h1>
          <p className="mt-5">Страница не найдена</p>
          <div className="sj-hero-links">
            <a href="/">Вернуться на главную</a>
            <a href="/help">Открыть справку</a>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default NotFound;
