import { useState } from "react";
import { Content } from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Dialog, DialogClose, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import HelpCenter from "@/pages/HelpCenter";

interface HelpCenterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function HelpCenterDialog({ open, onOpenChange }: HelpCenterDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay />
        <Content aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 w-full max-w-4xl -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl bg-white shadow-lg">
          <DialogTitle className="sr-only">Справочный центр</DialogTitle>
          <DialogClose aria-label="Закрыть справку"
            className="absolute right-4 top-3 z-10 grid size-10 place-items-center rounded-full bg-slate-100 text-slate-800 hover:bg-cyan-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-700">
            <X className="size-5" aria-hidden />
          </DialogClose>
          <div className="max-h-[85vh] overflow-y-auto overscroll-contain supports-[height:100dvh]:max-h-[90dvh]">
            <HelpCenter isModal onOpenSupport={() => onOpenChange(false)} />
          </div>
        </Content>
      </DialogPortal>
    </Dialog>
  );
}

export function useHelpCenterDialog() {
  const [open, setOpen] = useState(false);
  return { open, setOpen, openHelp: () => setOpen(true) };
}
