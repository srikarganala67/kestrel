import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Question } from '@phosphor-icons/react';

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
        className="ml-1 inline-flex cursor-help items-center text-[#949494] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-[#f5f5f5]"
      >
        <Question className="h-3.5 w-3.5" weight="regular" aria-hidden="true" />
      </button>
      {open &&
        pos &&
        createPortal(
          <span
            role="tooltip"
            className="pointer-events-none fixed z-[80] w-[248px] rounded-lg border border-white/15 bg-[#1f1f1f]/95 p-3 text-left caption-5 leading-snug text-[#d4d4d4] shadow-2xl backdrop-blur-md"
            style={{
              left: pos.left,
              top: pos.top,
              transform: pos.below ? 'none' : 'translateY(-100%)',
            }}
          >
            <span className="block title-5 text-[#f5f5f5]">{label}</span>
            <span className="mt-1 block text-[#b5b5b5]">{body}</span>
          </span>,
          document.body
        )}
    </span>
  );
}
