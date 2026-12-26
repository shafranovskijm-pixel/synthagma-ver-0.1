import { ArrowRight } from "lucide-react";
import { WorkspaceHero } from "@/components/workspace/WorkspaceHero";
import type { DirectorData } from "./DirectorReport";

type Props = {
  decision: DirectorData["decision"];
  workspaceKey: string;
  coverUrl?: string | null;
  coverPosition?: string;
  onOpen: () => void;
};

/** Reuse the private report in memory. Only the background ID is a device preference. */
export function DirectorHero({ decision, onOpen, ...appearance }: Props) {
  return (
    <WorkspaceHero {...appearance}
      eyebrow={decision ? "На решение · " + decision.id : "Всё рассмотрено"}
      title={decision?.title || "Нет открытых вопросов"}
      description={decision?.brief || "Ход выполнения принятых решений можно проверить в задачах."}>
      <button type="button" onClick={onOpen}>
        {decision ? "Рассмотреть решение" : "Открыть задачи"} <ArrowRight size={17} aria-hidden />
      </button>
    </WorkspaceHero>
  );
}
