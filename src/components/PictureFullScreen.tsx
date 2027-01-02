// A picture full screen (ticket #676): the whole window, dark around it, the
// picture as large as the window allows. Escape, the close button or a click
// anywhere closes it, and the focus goes back to `returnFocus`, the control
// that opened it, whether it was opened by a click, a tap or the keyboard.
import type { RefObject } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { XIcon } from "lucide-react";
import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";

interface Props {
  /** Already resolved: a web address or a data URL; not read again here. */
  src: string;
  alt: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the focus lands once it closes. */
  returnFocus: RefObject<HTMLElement | null>;
  /** Prefix of the test ids: `<testId>`, `-image`, `-close`. */
  testId: string;
}

export function PictureFullScreen({ src, alt, open, onOpenChange, returnFocus, testId }: Props) {
  const t = useT();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/90" />
        <DialogPrimitive.Content
          data-testid={testId}
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 outline-none"
          onClick={() => onOpenChange(false)}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            returnFocus.current?.focus();
          }}
        >
          <DialogPrimitive.Title className="sr-only">{alt}</DialogPrimitive.Title>
          <img
            data-testid={`${testId}-image`}
            src={src}
            alt={alt}
            className="block size-full object-contain"
          />
          <DialogPrimitive.Close asChild>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              data-testid={`${testId}-close`}
              aria-label={t.close}
              className="absolute top-3 right-3"
            >
              <XIcon />
            </Button>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
