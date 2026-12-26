import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Play, ArrowLeft } from "lucide-react";
import { getBaseUrl } from "@/utils/getBaseUrl";
import { toast } from "sonner";
import { getErrorMessage } from "@/utils/handleSupabaseError";
import { LandingHeroSection } from "@/components/course-landing/LandingHeroSection";
import { LandingAudienceSection } from "@/components/course-landing/LandingAudienceSection";
import { LandingProgramSection } from "@/components/course-landing/LandingProgramSection";
import { LandingBenefitsSection } from "@/components/course-landing/LandingBenefitsSection";
import { LandingCtaSection } from "@/components/course-landing/LandingCtaSection";
import { LandingLearnSection } from "@/components/course-landing/LandingLearnSection";
import { LandingProcessSection } from "@/components/course-landing/LandingProcessSection";
import { LandingTeachersSection } from "@/components/course-landing/LandingTeachersSection";
import { LandingReviewsSection } from "@/components/course-landing/LandingReviewsSection";
import { LandingPricingSection } from "@/components/course-landing/LandingPricingSection";
import { LandingFaqSection } from "@/components/course-landing/LandingFaqSection";
import { LandingThemeProvider } from "@/components/course-landing/LandingThemeProvider";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { getEnrollmentConfig, materialNotice, type MaterialNotice, type EnrollmentSubmission } from "@/lib/landing-enrollment";
import { captureLeadSource, getLeadTracking } from "@/lib/leadTracking";
import { getCourseLandingPresentation } from "@/lib/platformCourseCatalog";
import { LandingRequestReadError, pendingLandingRequest, resolveCourseLanding } from "@/lib/courseLandingRoute";
import { LANDING_REQUEST_ANCHOR, landingRequestLoginHref, takeLandingRequestPricing } from "@/lib/landingRequestReturn";
import { publicCoursePath } from "@/lib/publicCoursePath";
import { MARKETPLACE_ORG_ID } from "@/constants/marketplace";
import { courseInquiryExtra, courseInquiryNotificationHasWarning, coursePricingChoices, coursePricingLabel, selectedCoursePricing, validCourseContact } from "@/lib/courseLandingInquiry";

interface CourseData {
  id: string;
  title: string;
  description: string | null;
  duration: string | null;
  price: number;
  cover_image_url: string | null;
  landing_content: any;
  organization_id: string;
  accent_color: string | null;
  slug: string | null;
  require_enrollment_approval: boolean;
}

// Analytics injection
function useAnalytics(analytics: any) {
  useEffect(() => {
    if (!analytics) return;
    const scripts: HTMLScriptElement[] = [];
    if (analytics.yandex_metrika_id) {
      const s = document.createElement("script");
      s.innerHTML = `(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();for(var j=0;j<document.scripts.length;j++){if(document.scripts[j].src===r)return}k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})(window,document,"script","https://mc.yandex.ru/metrika/tag.js","ym");ym(${analytics.yandex_metrika_id},"init",{clickmap:true,trackLinks:true,accurateTrackBounce:true,webvisor:true});`;
      document.head.appendChild(s);
      scripts.push(s);
    }
    if (analytics.ga_tracking_id) {
      const s1 = document.createElement("script");
      s1.async = true;
      s1.src = `https://www.googletagmanager.com/gtag/js?id=${analytics.ga_tracking_id}`;
      document.head.appendChild(s1);
      scripts.push(s1);
      const s2 = document.createElement("script");
      s2.innerHTML = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${analytics.ga_tracking_id}');`;
      document.head.appendChild(s2);
      scripts.push(s2);
    }
    if (analytics.meta_pixel_id) {
      const s = document.createElement("script");
      s.innerHTML = `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${analytics.meta_pixel_id}');fbq('track','PageView');`;
      document.head.appendChild(s);
      scripts.push(s);
    }
    return () => { scripts.forEach((s) => s.remove()); };
  }, [analytics]);
}

export default function CourseLanding() {
  const { courseId, slug } = useParams<{ courseId?: string; slug?: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [course, setCourse] = useState<CourseData | null>(null);
  const [lessons, setLessons] = useState<any[]>([]);
  const [orgName, setOrgName] = useState("");
  const [isEnrolled, setIsEnrolled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [promoDiscount, setPromoDiscount] = useState<{ value: number; type: string } | null>(null);
  const [promoChecking, setPromoChecking] = useState(false);
  const [pendingRequestState, setPendingRequestState] = useState<{
    key: string; pending: boolean; createdAt?: string | null; justSubmitted?: boolean;
  } | null>(null);
  const [instantResult, setInstantResult] = useState<{ route: string; existing: boolean } | null>(null);
  const [instantLogin, setInstantLogin] = useState<string | null>(null);
  const [material, setMaterial] = useState<MaterialNotice>();
  const [pricingSelection, setPricingSelection] = useState<{ route: string; index: number } | null>(null);
  const [requestWarningRoute, setRequestWarningRoute] = useState<string | null>(null);
  const requestContextKey = JSON.stringify([courseId, slug, user?.id ?? null]);
  const instantRouteKey = requestContextKey;
  const requestScope = useRef({ key: requestContextKey, sending: false });
  if (requestScope.current.key !== requestContextKey) requestScope.current = { key: requestContextKey, sending: false };
  const requestCourse = useRef(course?.id);
  requestCourse.current = course?.id;
  const requestMounted = useRef(true);
  const requestForm = useRef<HTMLDivElement>(null);
  const hasPendingRequest = pendingRequestState?.key === requestContextKey && pendingRequestState.pending;
  const pendingDate = hasPendingRequest && pendingRequestState.createdAt && Number.isFinite(Date.parse(pendingRequestState.createdAt))
    ? new Date(pendingRequestState.createdAt).toLocaleDateString("ru-RU") : null;
  const instantSubmission = useRef({ route: instantRouteKey, phase: "idle" as "idle" | "sending" | "recovery" | "complete" });
  if (instantSubmission.current.route !== instantRouteKey) instantSubmission.current = { route: instantRouteKey, phase: "idle" };
  const [instantRecoveryRoute, setInstantRecoveryRoute] = useState<string | null>(null);
  const instantRecovery = instantRecoveryRoute === instantRouteKey;
  const instantComplete = instantResult?.route === instantRouteKey && instantSubmission.current.phase === "complete";

  const coursePresentation = course ? getCourseLandingPresentation(course) : null;
  const landingContent = coursePresentation?.landingContent as Record<string, any> | null;
  const analytics = landingContent?.analytics;
  const enrollmentConfig = getEnrollmentConfig(landingContent);
  const needsRequestLogin = !user && enrollmentConfig.mode === "request";
  const pricingVisible = (landingContent?.sections_order ?? ["pricing"]).includes("pricing")
    && !(landingContent?.sections_hidden ?? []).includes("pricing");
  const pricingSelectable = enrollmentConfig.mode !== "instant" && pricingVisible && coursePricingChoices(landingContent?.pricing?.tiers).length > 0;
  const selectedPricing = pricingSelectable && pricingSelection?.route === requestContextKey
    ? selectedCoursePricing(landingContent?.pricing?.tiers, pricingSelection.index) : null;
  useAnalytics(analytics);

  const { hash } = useLocation();
  const handledReturn = useRef<string | null>(null);
  useEffect(() => {
    if (hash !== "#" + LANDING_REQUEST_ANCHOR || !user?.id || !course || loading || loadError ||
        pendingRequestState?.key !== requestContextKey || handledReturn.current === requestContextKey) return;
    handledReturn.current = requestContextKey;
    const canChoose = enrollmentConfig.mode === "request" && pricingSelectable && !hasPendingRequest && !isEnrolled;
    const saved = takeLandingRequestPricing({ courseId: course.id, slug }, canChoose ? landingContent?.pricing?.tiers : null);
    if (saved) setPricingSelection({ route: requestContextKey, index: saved.tier_index });
    requestForm.current?.scrollIntoView?.({ block: "center" });
  }, [hash, user?.id, course, loading, loadError, pendingRequestState?.key, requestContextKey,
    enrollmentConfig.mode, pricingSelectable, hasPendingRequest, isEnrolled, slug, landingContent]);

  useEffect(() => {
    captureLeadSource();
  }, []);
  useEffect(() => {
    requestMounted.current = true;
    return () => { requestMounted.current = false; };
  }, []);

  useEffect(() => {
    if (courseId || slug) loadCourse();
  }, [courseId, slug, user?.id]);

  const loadCourse = async () => {
    const scope = requestScope.current;
    const current = () => requestMounted.current && requestScope.current === scope;
    setLoading(true);
    setMaterial(undefined);
    setPricingSelection(null);
    setLoadError("");
    setCourse(null);
    try {
      const resolved = await resolveCourseLanding(courseId, slug, user?.id);
      if (!current()) return;
      if (!resolved) {
        setLoadError("Курс по этой ссылке недоступен.");
        return;
      }
      const courseData = resolved.course;

      const [lessonsRes, orgRes] = await Promise.all([
        supabase.from("lessons").select("id, title, type, order_index").eq("course_id", courseData.id).order("order_index"),
        supabase.from("organizations").select("name").eq("id", courseData.organization_id).maybeSingle(),
      ]);
      if (!current()) return;
      setCourse(courseData);
      setLessons(lessonsRes.data || []);
      setOrgName(orgRes.data?.name || "");
      setIsEnrolled(resolved.enrolled);
      setPendingRequestState({ key: requestContextKey, pending: resolved.pending, createdAt: resolved.pendingCreatedAt });
      setRequestWarningRoute(null);
    } catch (error) {
      if (current()) setLoadError(error instanceof LandingRequestReadError ? error.message : "Не удалось загрузить курс. Попробуйте ещё раз.");
    } finally {
      if (current()) setLoading(false);
    }
  };

  const checkPromoCode = async () => {
    if (!promoCode.trim() || !course) return;
    setPromoChecking(true);
    const { data } = await supabase
      .from("course_promo_codes")
      .select("discount_value, discount_type, is_active, max_uses, used_count, valid_until")
      .eq("course_id", course.id)
      .eq("code", promoCode.toUpperCase())
      .eq("is_active", true)
      .maybeSingle();

    if (data && (!data.max_uses || data.used_count < data.max_uses) && (!data.valid_until || new Date(data.valid_until) > new Date())) {
      setPromoDiscount({ value: data.discount_value, type: data.discount_type });
      toast.success(`Промокод применён: -${data.discount_value}${data.discount_type === "percent" ? "%" : "₽"}`);
    } else {
      setPromoDiscount(null);
      toast.error("Промокод недействителен");
    }
    setPromoChecking(false);
  };

  const getDiscountedPrice = () => {
    const sourcePrice = coursePresentation?.price ?? 0;
    if (!course || !promoDiscount) return sourcePrice;
    if (promoDiscount.type === "percent") return Math.max(0, Math.round(sourcePrice * (1 - promoDiscount.value / 100)));
    return Math.max(0, sourcePrice - promoDiscount.value);
  };

  const handleEnroll = async (formData?: EnrollmentSubmission) => {
    if (!course || isEnrolled) return;
    if (needsRequestLogin) {
      // Return only to this course. Do not copy visitor details into the URL or submit on login.
      navigate(landingRequestLoginHref({ courseId: course.id, slug }, selectedPricing));
      return;
    }
    if (enrollmentConfig.mode !== "instant" && hasPendingRequest) {
      toast.info("Заявка уже отправлена. Уточнить тариф можно в учебном центре.");
      return;
    }
    if (pricingSelectable && !selectedPricing) {
      toast.info("Выберите тариф для заявки");
      const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-course-pricing-options] [role="radio"]'));
      const first = cards.find(node => node.getClientRects().length > 0) ?? cards[0];
      first?.scrollIntoView?.({ block: "center", behavior: "smooth" });
      first?.focus();
      return;
    }

    if (enrollmentConfig.mode !== "payment" && !formData) {
      // The hero must not bypass the visible form or its required fields.
      if (!requestForm.current) {
        toast.info("Форма записи недоступна. Свяжитесь с учебным центром.");
        return;
      }
      const target = requestForm.current.querySelector("form") ?? requestForm.current;
      target.scrollIntoView?.({ block: "center", behavior: "smooth" });
      target.querySelector<HTMLElement>("input, textarea, select, button")?.focus({ preventScroll: true });
      return;
    }
    if (enrollmentConfig.mode !== "payment" && (enrollmentConfig.mode === "instant" || enrollmentConfig.consent_required)
      && formData?.consent !== true) {
      toast.error("Подтвердите согласие на обработку персональных данных");
      return;
    }
    if (formData && !validCourseContact(formData)) {
      toast.error("Проверьте длину и формат контактных данных");
      return;
    }

    const tracking = getLeadTracking();

    // ── Режим INSTANT — самозачисление через edge-функцию (не требует логина) ──
    if (enrollmentConfig.mode === "instant") {
      if (!formData?.email || !formData.name || formData.name.trim().length < 2) {
        toast.error("Укажите имя не короче двух символов и почту");
        return;
      }
      if (instantSubmission.current.phase !== "idle") return;
      const submission = instantSubmission.current;
      setInstantLogin(null);
      submission.phase = "sending";
      const stillCurrent = () => requestMounted.current && instantSubmission.current === submission;
      const requireRecovery = () => {
        if (!stillCurrent()) return;
        submission.phase = "recovery"; setInstantRecoveryRoute(instantRouteKey);
        toast.error("Завершение записи требует проверки", { description: "Не отправляйте форму повторно. Обратитесь в учебный центр, чтобы проверить созданную запись." });
      };
      try {
        const { data, error } = await supabase.functions.invoke("landing-self-enroll", {
          body: {
            course_id: course.id,
            full_name: formData.name,
            email: formData.email,
            phone: formData.phone || undefined,
            extra: formData.extra,
            consent: formData.consent,
            source: tracking.source,
            utm: tracking.utm,
            landing_referrer: tracking.landing_referrer,
          },
        });
        if (!stillCurrent()) return;
        if (error) {
          // Only explicit pre-Auth validation/restriction responses allow a
          // corrected form submission. Other errors may hide a committed claim.
          const response = (error as { context?: unknown }).context;
          if (response instanceof Response && response.status === 401) {
            const reason = await response.clone().json().catch(() => null);
            if (!stillCurrent()) return;
            if (reason?.code === "SIGN_IN_REQUIRED") {
              submission.phase = "idle";
              setInstantLogin(instantRouteKey);
              return;
            }
          }
          if (response instanceof Response && [400, 403, 404, 405, 429].includes(response.status)) {
            submission.phase = "idle"; toast.error("Не удалось завершить запись", { description: "Проверьте данные формы и доступность записи в учебном центре." });
          } else requireRecovery();
          return;
        }
        if ((data as any)?.recovery_required === true) { requireRecovery(); return; }
        if ((data as any)?.error) {
          requireRecovery();
          return;
        }
        if ((data as any)?.ok !== true || typeof (data as any)?.created_new !== "boolean" || typeof (data as any)?.enrolled !== "boolean") { requireRecovery(); return; }
        submission.phase = "complete";
        const existing = data.enrolled === false;
        const redirect = !existing && enrollmentConfig.success_url;
        if (redirect && /^(?:https:\/\/|\/(?!\/))/i.test(redirect) && !/[\\\s]/.test(redirect)) {
          window.location.href = redirect;
          return;
        }
        if (enrollmentConfig.lead_magnet_url && !existing) setMaterial(materialNotice(data, true));
        setInstantResult({ route: instantRouteKey, existing });
        toast.success(existing ? "Вы уже записаны на курс" : "Вы зачислены на курс");
      } catch (e: any) {
        console.error("self-enroll error:", e);
        requireRecovery();
      }
      return;
    }

    // A guest in request mode has already been offered a return to this course.
    if (!user) {
      navigate("/login");
      return;
    }
    const scope = requestScope.current;
    const savedCourseId = course.id;
    const requestIsCurrent = () => requestMounted.current && requestScope.current === scope && requestCourse.current === savedCourseId;
    if (scope.sending || scope.key !== requestContextKey || !requestIsCurrent()) return;
    const notifySavedRequest = async (requestId: string) => {
      let notifyResult: { data?: unknown; error?: unknown };
      try {
        notifyResult = await supabase.functions.invoke("notify-enrollment-request", {
          body: { course_id: savedCourseId, request_id: requestId },
        });
      } catch (error) { notifyResult = { error }; }
      if (!requestIsCurrent()) return;
      if (enrollmentConfig.mode === "request" && enrollmentConfig.lead_magnet_url) {
        setMaterial(materialNotice(notifyResult.error ? null : notifyResult.data));
      }
      const warning = courseInquiryNotificationHasWarning(notifyResult);
      setRequestWarningRoute(warning ? requestContextKey : null);
      if (warning) toast.info("Заявка сохранена. Доставка уведомления учебному центру требует проверки.");
      else toast.success("Заявка сохранена");
    };

    // Free and priced requests share the same uniqueness and notification rules.
    scope.sending = true;
    try {
      const alreadyPending = async () => {
        const { data, error } = await pendingLandingRequest(savedCourseId, user.id);
        if (!requestIsCurrent()) return true;
        if (error) throw new LandingRequestReadError();
        if (!data) return false;
        setPendingRequestState({ key: requestContextKey, pending: true, createdAt: data.created_at });
        toast.info("Вы уже отправляли заявку на этот курс");
        return true;
      };
      if (await alreadyPending() || !requestIsCurrent()) return;
      const requestId = crypto.randomUUID();
      const { error } = await supabase.from("enrollment_requests").insert({
        id: requestId,
        user_id: user.id,
        course_id: savedCourseId,
        status: "pending",
        source: tracking.source,
        utm: tracking.utm,
        landing_referrer: tracking.landing_referrer,
        extra_fields: {
          ...courseInquiryExtra(formData?.extra, selectedPricing, formData),
          ...(enrollmentConfig.mode === "request" && enrollmentConfig.consent_required && formData?.consent
            ? { _sintagma_course_consent: { v: 1, accepted: true, url: enrollmentConfig.consent_url } } : {}),
        },
      } as any);
      if (error) {
        if (!requestIsCurrent()) return;
        if (error.code === "23505") {
          // UNIQUE(course_id, user_id) also covers old, resolved applications.
          if (!await alreadyPending() && requestIsCurrent()) {
            toast.info("Повторная заявка не создана. Уточните статус предыдущей заявки в учебном центре.");
          }
          return;
        }
        throw error;
      }
      if (requestIsCurrent()) setPendingRequestState({ key: requestContextKey, pending: true, justSubmitted: true });
      await notifySavedRequest(requestId);
    } catch (error) {
      if (!requestIsCurrent()) return;
      if (error instanceof LandingRequestReadError) toast.error(error.message);
      else toast.error("Ошибка отправки заявки", { description: getErrorMessage(error) });
    } finally {
      scope.sending = false;
    }
  };

  if (loading || (course && pendingRequestState?.key !== requestContextKey)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <SigmaSpinner size="lg" />
      </div>
    );
  }

  if (!course) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-4 text-center">
      <p role="alert">{loadError || "Курс недоступен."}</p>
      <Button onClick={() => void loadCourse()}>Повторить загрузку</Button>
      <Button variant="ghost" onClick={() => navigate(-1)}>Назад</Button>
    </div>
  );

  const externalUrl = landingContent?.external_url;
  if (externalUrl) {
    window.location.href = externalUrl;
    return null;
  }

  const finalPrice = promoDiscount ? getDiscountedPrice() : coursePresentation!.price;

  // Landing content with defaults
  const hero = landingContent?.hero || {};
  const audience = landingContent?.audience || { title: "Кому подойдёт этот курс?", description: "", items: [] };
  const learn = landingContent?.learn || { title: "", description: "", items: [] };
  const process = landingContent?.process || { title: "", content: "" };
  const benefits = landingContent?.benefits || [];
  const teachers = landingContent?.teachers || { title: "Преподаватели курса", description: "", items: [] };
  const reviews = landingContent?.reviews || { title: "Отзывы о курсе", items: [] };
  const pricing = landingContent?.pricing || { title: "Выберите подходящий тариф", tiers: [] };
  const faq = landingContent?.faq || { title: "Часто задаваемые вопросы", items: [] };
  const cta = landingContent?.cta || { title: "Запись на курс", subtitle: "" };
  const sectionsOrder: string[] = landingContent?.sections_order || ["hero", "audience", "learn", "program", "process", "benefits", "teachers", "reviews", "pricing", "faq", "cta"];
  const sectionsHidden: string[] = landingContent?.sections_hidden || [];

  // Migrate old string[] audience items
  const audienceItems = audience.items?.length > 0 && typeof audience.items[0] === "string"
    ? audience.items.map((s: string) => ({ icon: "check-circle", title: s, description: "" }))
    : audience.items || [];

  const enrollBtn = isEnrolled ? (
    <Button size="lg" className="gap-2" onClick={() => navigate(`/course/${course.id}/learn`)}>
      <Play className="w-5 h-5" />Продолжить обучение
    </Button>
  ) : instantComplete ? (
    <Button size="lg" disabled>{instantResult.existing ? "Вы уже записаны на курс" : "Вы зачислены на курс"}</Button>
  ) : instantRecovery ? (
    <Button size="lg" disabled className="gap-2 opacity-80">Запись требует проверки</Button>
  ) : hasPendingRequest && enrollmentConfig.mode !== "instant" ? (
    <Button size="lg" disabled className="gap-2 opacity-80">
      {pendingDate ? `Заявка от ${pendingDate}` : "Заявка отправлена"}
    </Button>
  ) : (
    <div className="flex items-center gap-2">
      {coursePresentation!.price > 0 && (
        <>
          <Input value={promoCode} onChange={(e) => setPromoCode(e.target.value)} placeholder="Промокод" className="bg-white/10 border-white/20 text-white placeholder:text-white/50 w-32" />
          <Button variant="secondary" size="sm" onClick={checkPromoCode} disabled={promoChecking}>
            {promoChecking ? <SigmaSpinner size="sm" /> : "OK"}
          </Button>
        </>
      )}
      <Button size="lg" onClick={() => handleEnroll()} className="bg-white text-black hover:bg-white/90">
        {needsRequestLogin ? "Войти для подачи заявки" : enrollmentConfig.mode === "instant" ? "Записаться на курс" : enrollmentConfig.mode === "request" || finalPrice <= 0 ? "Оставить заявку" : "Купить курс"}
      </Button>
    </div>
  );

  const renderPublicSection = (sectionId: string) => {
    if (sectionsHidden.includes(sectionId)) return null;
    switch (sectionId) {
      case "hero":
        return (
          <LandingHeroSection
            key={sectionId}
            title={course.title}
            subtitle={hero.subtitle || course.description || ""}
            orgName={orgName}
            backgroundUrl={hero.background_url}
            coverImageUrl={course.cover_image_url}
            accentColor={course.accent_color}
            price={finalPrice}
            showPrice={hero.show_price !== false}
            lessonsCount={lessons.length}
            duration={course.duration}
            enrollButton={enrollBtn}
          />
        );
      case "audience":
        return audienceItems.length > 0 ? (
          <LandingAudienceSection key={sectionId} title={audience.title} description={audience.description} items={audienceItems} />
        ) : null;
      case "learn":
        return learn.items?.length > 0 ? (
          <LandingLearnSection key={sectionId} title={learn.title} description={learn.description} items={learn.items} />
        ) : null;
      case "program":
        return <LandingProgramSection key={sectionId} lessons={lessons} accentColor={course.accent_color} />;
      case "process":
        return process.content ? (
          <LandingProcessSection key={sectionId} title={process.title} content={process.content} />
        ) : null;
      case "benefits":
        return benefits.length > 0 ? <LandingBenefitsSection key={sectionId} benefits={benefits} /> : null;
      case "teachers":
        return teachers.items?.length > 0 ? (
          <LandingTeachersSection key={sectionId} title={teachers.title} description={teachers.description} teachers={teachers.items} />
        ) : null;
      case "reviews":
        return reviews.items?.length > 0 ? (
          <LandingReviewsSection key={sectionId} title={reviews.title} reviews={reviews.items} />
        ) : null;
      case "pricing":
        return pricing.tiers?.length > 0 ? (
          <LandingPricingSection key={sectionId} title={pricing.title} tiers={pricing.tiers}
            selectedTierIndex={selectedPricing?.tier_index ?? null}
            onSelectTier={pricingSelectable && !isEnrolled && !hasPendingRequest ? index => setPricingSelection({ route: requestContextKey, index }) : undefined} />
        ) : null;
      case "faq":
        return faq.items?.length > 0 ? (
          <LandingFaqSection key={sectionId} title={faq.title} items={faq.items} />
        ) : null;
      case "cta": {
        if (instantRecovery) return <section key={sectionId} className="py-20 px-6 landing-bg-cta"><div role="status" className="max-w-md mx-auto bg-card border border-border rounded-2xl p-8 space-y-3">
          <h2 className="text-xl font-bold">Завершение записи требует проверки</h2><p className="text-muted-foreground">Не отправляйте форму повторно: учётная запись могла быть создана. Обратитесь в учебный центр, чтобы проверить результат записи.</p>
        </div></section>;
        if (needsRequestLogin) return (
          <section key={sectionId} className="py-20 px-6 landing-bg-cta">
            <div className="max-w-md mx-auto text-center bg-card border border-border rounded-2xl p-8 space-y-3">
              <h2 className="text-xl font-bold">{cta.title}</h2>
              {selectedPricing && <p className="font-medium">Вы выбрали {coursePricingLabel(selectedPricing)}</p>}
              <p className="text-sm text-muted-foreground">После входа вы вернётесь к форме. Заявка уйдёт менеджеру только после нажатия «Оставить заявку».</p>
              <Button size="lg" onClick={() => handleEnroll()}>Войти для подачи заявки</Button>
              <p className="text-sm text-muted-foreground">Нет аккаунта ученика? Попросите учебный центр выдать доступ или прислать ссылку для регистрации.</p>
            </div>
          </section>
        );
        const content = (
          <LandingCtaSection
            key={sectionId}
            title={cta.title}
            subtitle={cta.subtitle}
            accentColor={course.accent_color}
            onSubmit={handleEnroll}
            isEnrolled={isEnrolled}
            price={finalPrice}
            enrollmentConfig={enrollmentConfig}
            submitted={instantComplete}
            existingEnrollment={instantResult?.existing}
            material={material}
            requestPending={enrollmentConfig.mode !== "instant" && hasPendingRequest}
            requestJustSubmitted={hasPendingRequest && pendingRequestState.justSubmitted}
            requestDate={pendingDate}
            requestNotificationWarning={requestWarningRoute === requestContextKey}
            selectedPricingLabel={selectedPricing ? coursePricingLabel(selectedPricing) : undefined}
          />
        );
        return <div key={sectionId} id={LANDING_REQUEST_ANCHOR} ref={requestForm}>
          {content}
          {instantLogin === instantRouteKey && !instantComplete && !isEnrolled &&
            <div role="alert" className="max-w-md mx-auto px-6 pb-10 text-center space-y-3">
              {user ? <p>Для записи нужен аккаунт ученика с указанной почтой. Откройте эту страницу в другом профиле браузера или выйдите из текущего аккаунта через меню. Затем войдите как ученик и подтвердите запись.</p> : <>
                <p>Для записи с этим адресом войдите в свой аккаунт ученика. После входа проверьте курс и подтвердите запись.</p>
                <Button onClick={() => navigate(landingRequestLoginHref({ courseId: course.id, slug }, null))}>Войти как ученик</Button>
              </>}
            </div>}
        </div>;
      }
      default:
        return null;
    }
  };

  const seoData = landingContent?.seo || {};
  const metaTitle = seoData.meta_title || `${course.title} — ${orgName}`;
  const metaDescription = seoData.meta_description || (course.description ? course.description.substring(0, 160) : `Курс «${course.title}» от ${orgName}`);
  const metaKeywords = seoData.keywords || "";
  const ogImage = seoData.og_image_url || course.cover_image_url || "";
  const canonicalUrl = seoData.canonical_url || getBaseUrl() + publicCoursePath(course, course.organization_id === MARKETPLACE_ORG_ID);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Course",
    name: course.title,
    description: course.description || "",
    provider: { "@type": "Organization", name: orgName },
    ...(ogImage ? { image: ogImage } : {}),
    ...(coursePresentation!.price > 0
      ? { offers: { "@type": "Offer", price: finalPrice, priceCurrency: "RUB", availability: "https://schema.org/InStock" } }
      : { isAccessibleForFree: true }),
    ...(lessons.length > 0 ? { hasCourseInstance: { "@type": "CourseInstance", courseMode: "online" } } : {}) };

  return (
    <div className="min-h-screen bg-background relative">
      {/* Back button */}
      <button
        onClick={() => navigate(-1)}
        className="fixed top-4 left-4 z-50 flex items-center gap-2 bg-background/80 backdrop-blur-sm border border-border rounded-xl px-4 py-2 text-sm font-medium hover:bg-accent transition-colors shadow-sm"
      >
        <ArrowLeft className="w-4 h-4" />
        Назад
      </button>
      <Helmet>
        <title>{metaTitle}</title>
        <meta name="description" content={metaDescription} />
        {metaKeywords && <meta name="keywords" content={metaKeywords} />}
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href={canonicalUrl} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={metaTitle} />
        <meta property="og:description" content={metaDescription} />
        <meta property="og:url" content={canonicalUrl} />
        {ogImage && <meta property="og:image" content={ogImage} />}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={metaTitle} />
        <meta name="twitter:description" content={metaDescription} />
        {ogImage && <meta name="twitter:image" content={ogImage} />}
        <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
      </Helmet>
      <LandingThemeProvider theme={landingContent?.theme} accent={course.accent_color}>
        {sectionsOrder.map((sectionId) => renderPublicSection(sectionId))}
      </LandingThemeProvider>
    </div>
  );
}
