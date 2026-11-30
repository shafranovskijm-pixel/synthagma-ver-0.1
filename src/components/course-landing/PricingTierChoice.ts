import type { HTMLAttributes, KeyboardEvent } from "react";
import { coursePricingChoices, coursePricingLabel } from "@/lib/courseLandingInquiry";

export interface PricingSelectionProps {
  selectedTierIndex?: number | null;
  onSelectTier?: (index: number) => void;
}
type ChoiceProps = PricingSelectionProps & { isEditing?: boolean; tiers: { name: string; price: number }[] };

/** Adds interaction to the existing card; editor controls and stored tiers stay unchanged. */
export function pricingTierChoice(props: ChoiceProps, index: number): HTMLAttributes<HTMLElement> {
  const choices = coursePricingChoices(props.tiers);
  const tier = choices.find(item => item.index === index);
  if (props.isEditing || !props.onSelectTier || !tier) return {};
  const selected = props.selectedTierIndex === index;
  const select = props.onSelectTier;
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === " " || event.key === "Enter") { event.preventDefault(); select(index); return; }
    const position = choices.findIndex(item => item.index === index);
    let next: number | undefined;
    if (["ArrowRight", "ArrowDown"].includes(event.key)) next = choices[(position + 1) % choices.length]?.index;
    if (["ArrowLeft", "ArrowUp"].includes(event.key)) next = choices[(position + choices.length - 1) % choices.length]?.index;
    if (event.key === "Home") next = choices[0]?.index;
    if (event.key === "End") next = choices.at(-1)?.index;
    if (next === undefined) return;
    event.preventDefault(); select(next);
    const group = event.currentTarget.closest('[role="radiogroup"]');
    queueMicrotask(() => {
      const nodes = Array.from(group?.querySelectorAll<HTMLElement>(`[data-course-tier-choice="${next}"]`) ?? []);
      (nodes.find(node => node.getClientRects().length > 0) ?? nodes[0])?.focus();
    });
  };
  return {
    role: "radio", "aria-checked": selected,
    "aria-label": coursePricingLabel({ tier_index: index, name: tier.name, price: tier.price }),
    tabIndex: selected || props.selectedTierIndex == null && choices[0]?.index === index ? 0 : -1,
    onClick: () => select(index), onKeyDown,
    ...{ "data-course-tier-choice": String(index), "data-course-tier-selected": selected ? "true" : "false" },
  };
}
