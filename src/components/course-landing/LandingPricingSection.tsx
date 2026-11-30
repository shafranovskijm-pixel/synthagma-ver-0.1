import { useLandingTheme } from "./LandingThemeProvider";
import { PricingCards } from "./variants/PricingCards";
import { PricingHighlightMiddle } from "./variants/PricingHighlightMiddle";
import { PricingComparison } from "./variants/PricingComparison";
import { PricingHeroFocus } from "./variants/PricingHeroFocus";
import { PricingLanguageLevels } from "./variants/PricingLanguageLevels";
import { PricingPackageJson } from "./variants/PricingPackageJson";
import { PricingAuroraSpotlight } from "./variants/PricingAuroraSpotlight";
import type { PricingSelectionProps } from "./PricingTierChoice";
import { coursePricingLabel, selectedCoursePricing } from "@/lib/courseLandingInquiry";

export interface PricingTier {
  name: string;
  price: number;
  features: string[];
  is_popular: boolean;
}

interface Props extends PricingSelectionProps {
  title: string;
  tiers: PricingTier[];
  isEditing?: boolean;
  onTitleChange?: (v: string) => void;
  onTierChange?: (index: number, field: keyof PricingTier, value: any) => void;
  onTierFeatureChange?: (tierIndex: number, featureIndex: number, value: string) => void;
  onAddTierFeature?: (tierIndex: number) => void;
  onRemoveTierFeature?: (tierIndex: number, featureIndex: number) => void;
  onAddTier?: () => void;
  onRemoveTier?: (index: number) => void;
}

/** Диспетчер Pricing — выбирает variant по `theme.pricing_layout`. */
export function LandingPricingSection(props: Props) {
  const { theme } = useLandingTheme();
  const Variant = (() => {
    switch (theme.pricing_layout) {
      case "highlight-middle": return PricingHighlightMiddle;
      case "comparison": return PricingComparison;
      case "hero-focus": return PricingHeroFocus;
      case "language-levels": return PricingLanguageLevels;
      case "package-json": return PricingPackageJson;
      default: return PricingCards;
    }
  })();
  const content = theme.pricing_layout === "aurora-spotlight" ? <PricingAuroraSpotlight {...props} /> : (
    <div className="landing-bg-pricing">
      <Variant {...props} />
    </div>
  );
  if (props.isEditing || !props.onSelectTier) return content;
  const selected = selectedCoursePricing(props.tiers, props.selectedTierIndex);
  return <div role="radiogroup" aria-label="Тариф для заявки" tabIndex={-1} data-course-pricing-options
    className="[&_[data-course-tier-choice]]:cursor-pointer [&_[data-course-tier-choice]]:outline-offset-4 [&_[data-course-tier-choice]:focus-visible]:outline [&_[data-course-tier-choice]:focus-visible]:outline-2 [&_[data-course-tier-choice]:focus-visible]:outline-primary [&_[data-course-tier-selected=true]]:ring-2 [&_[data-course-tier-selected=true]]:ring-primary">
    {content}
    <p role="status" aria-live="polite" className="px-6 pb-6 text-center text-sm text-muted-foreground">
      {selected ? `Выбрано: ${coursePricingLabel(selected)}` : "Нажмите на подходящий тариф, чтобы указать его в заявке."}
    </p>
  </div>;
}
