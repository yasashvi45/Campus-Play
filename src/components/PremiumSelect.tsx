import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';

export interface SelectOption<T extends string | number = string> {
  value: T;
  label: string;
  description?: string;
}

interface PremiumSelectProps<T extends string | number = string> {
  label?: string;
  value: T;
  options: Array<SelectOption<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  compact?: boolean;
  sheetTitle?: string;
}

export function PremiumSelect<T extends string | number = string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  placeholder = 'Select option',
  className = '',
  compact = false,
  sheetTitle,
}: PremiumSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const selected = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        // Only auto-close desktop popover via outside click; mobile uses backdrop button
        if (window.innerWidth >= 768) {
          setOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  const handleSelect = (optValue: T) => {
    onChange(optValue);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {label && (
        <span className="block text-xs text-[#A0A9BC] mb-1.5 font-medium">{label}</span>
      )}
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full flex items-center justify-between gap-2 text-left rounded-xl bg-[#0D1324] border border-white/12 hover:border-[#9B6DFF]/55 focus-visible:outline-2 focus-visible:outline-[#32D5F5] text-[#F5F6FA] transition-colors cursor-pointer disabled:opacity-45 disabled:pointer-events-none ${
          compact ? 'min-h-[40px] px-3 text-xs' : 'min-h-[44px] px-3.5 text-sm'
        } ${open ? 'border-[#9B6DFF] ring-1 ring-[#9B6DFF]/40' : ''}`}
      >
        <span className="truncate font-medium">
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#A0A9BC] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#32D5F5]' : ''
          }`}
        />
      </button>

      {open && (
        <>
          {/* Desktop anchored dark glass dropdown */}
          <div
            id={listboxId}
            role="listbox"
            className="hidden md:block absolute left-0 right-0 mt-1.5 z-50 max-h-72 overflow-y-auto clean-scroll rounded-xl bg-[#0D1324]/98 backdrop-blur-xl border border-white/14 shadow-[0_18px_48px_-12px_rgba(0,0,0,0.85)] p-1.5"
          >
            {options.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => handleSelect(opt.value)}
                  className={`w-full flex items-start justify-between gap-3 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#9B6DFF]/20 text-[#F5F6FA]'
                      : 'text-[#C8D0E0] hover:bg-white/6 hover:text-[#F5F6FA]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{opt.label}</div>
                    {opt.description && (
                      <div className="text-[11px] text-[#A0A9BC] mt-0.5 leading-snug">
                        {opt.description}
                      </div>
                    )}
                  </div>
                  {active && <Check className="w-4 h-4 text-[#32D5F5] shrink-0 mt-0.5" />}
                </button>
              );
            })}
          </div>

          {/* Mobile bottom-sheet selector */}
          <div className="md:hidden fixed inset-0 z-[70] flex flex-col justify-end">
            <button
              type="button"
              aria-label="Close options"
              onClick={() => setOpen(false)}
              className="absolute inset-0 bg-black/70 backdrop-blur-[2px] cursor-pointer"
            />
            <div className="relative z-10 w-full max-h-[75vh] flex flex-col rounded-t-2xl bg-[#0D1324] border-t border-white/15 shadow-[0_-18px_50px_rgba(0,0,0,0.85)] animate-sheet-up pb-safe">
              <div className="flex justify-center pt-2.5 pb-1 shrink-0">
                <div className="w-10 h-1 rounded-full bg-white/20" />
              </div>
              <div className="flex items-center justify-between gap-3 px-4 pb-3 border-b border-white/10 shrink-0">
                <h4 className="font-display text-lg font-bold tracking-wide text-[#F5F6FA] truncate">
                  {sheetTitle || label || placeholder}
                </h4>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close menu"
                  className="p-2 rounded-lg text-[#A0A9BC] hover:text-white hover:bg-white/8 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-y-auto clean-scroll p-2.5 space-y-1">
                {options.map((opt) => {
                  const active = opt.value === value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => handleSelect(opt.value)}
                      className={`w-full min-h-[48px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#9B6DFF]/22 border border-[#9B6DFF]/45 text-[#F5F6FA]'
                          : 'bg-[#141D32]/60 border border-transparent text-[#D6DCE8] active:bg-[#1C2844]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">{opt.label}</div>
                        {opt.description && (
                          <div className="text-xs text-[#A0A9BC] mt-0.5 leading-snug">
                            {opt.description}
                          </div>
                        )}
                      </div>
                      {active && <Check className="w-4 h-4 text-[#32D5F5] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
