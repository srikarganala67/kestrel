import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';

interface InfoTipProps {
  label: string;
  body: string;
}

/**
 * Accessible inline tooltip rendered in a portal so it is never clipped
 * inside scrollable or backdrop-filtered floating panels.
 */
export function InfoTip({ label, body }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  const syncPosition = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const tipWidth = 248;
    const clampedLeft = Math.max(12, Math.min(window.innerWidth - tipWidth - 12, rect.left + rect.width / 2 - tipWidth / 2));
    const below = rect.top < 110;
    setPos({
      left: clampedLeft,
      top: below ? rect.bottom + 8 : rect.top - 8,
      below,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    syncPosition();
    const onScroll = () => setOpen(false);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open, syncPosition]);

  return (
    <span className="relative inline-flex items-center align-middle">
      <button
        ref={btnRef}
        type="button"
        onMouseEnter={() => {
          syncPosition();
          setOpen(true);
        }}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => {
          syncPosition();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          if (!open) syncPosition();
          setOpen((v) => !v);
        }}
        aria-label={`Explain ${label}`}
        className="ml-1 inline-flex cursor-help items-center text-[#7d828e] transition-colors hover:text-[#eef0f4]"
      >
        <HelpCircle className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
      </button>
      {open &&
        pos &&
        createPortal(
          <span
            role="tooltip"
            className="pointer-events-none fixed z-[80] w-[248px] rounded-[8px] border border-[rgba(238,240,244,0.14)] bg-[#14161b]/95 px-3 py-2 text-left text-[11.5px] font-normal leading-snug text-[#d2d6df] shadow-2xl backdrop-blur-md"
            style={{
              left: pos.left,
              top: pos.top,
              transform: pos.below ? 'none' : 'translateY(-100%)',
            }}
          >
            <span className="block font-medium text-[#eef0f4]">{label}</span>
            <span className="mt-0.5 block text-[#a0a5b1]">{body}</span>
          </span>,
          document.body
        )}
    </span>
  );
}
