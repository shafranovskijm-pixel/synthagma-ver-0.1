import { PublicHeader } from "@/components/journey/PublicHeader";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { RadioPlayerButton } from "@/components/radio/RadioPlayerButton";
import { TooltipProvider } from "@/components/ui/tooltip";

export function LandingHeader() {
  return (
    <PublicHeader controls={
      <>
        <TooltipProvider><RadioPlayerButton publicHeader /></TooltipProvider>
        <ThemeToggle />
      </>
    } />
  );
}
