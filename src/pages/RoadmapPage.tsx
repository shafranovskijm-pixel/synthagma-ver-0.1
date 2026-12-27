import { PublicHeader } from "@/components/journey/PublicHeader";
import { Helmet } from "react-helmet-async";
import { Roadmap } from "@/components/landing/Roadmap";
import { Footer } from "@/components/landing/Footer";
import { ScrollToTop } from "@/components/ui/ScrollToTop";

const RoadmapPage = () => {
  return (
    <>
      <Helmet>
        <title>Дорожная карта — СИНТАГМА</title>
        <meta name="description" content="Как развивается СИНТАГМА. Создание курсов, обучение, документы, отраслевые модули и предложения учебных центров." />
      </Helmet>

      <div className="sj-public sj-light min-h-screen bg-background">
        <PublicHeader />
        <main><Roadmap /></main>
        <Footer />
        <ScrollToTop />
      </div>
    </>
  );
};

export default RoadmapPage;
