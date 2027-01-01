import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type PremiumButtonVariant =
  | 'primary'
  | 'gold'
  | 'secondary'
  | 'danger'
  | 'ghost'
  | 'icon';

export interface PremiumButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PremiumButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  fullWidth?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<PremiumButtonVariant, string> = {
  primary:
    'bg-gradient-to-r from-[#9B6DFF] to-[#7A4CE0] hover:from-[#AD87FF] hover:to-[#8B5CF6] text-white border border-white/15 shadow-[0_6px_20px_-6px_rgba(155,109,255,0.65)]',
  gold:
    'bg-gradient-to-r from-[#E8BD64] to-[#D4A23F] hover:from-[#F2CC79] hover:to-[#E2B24E] text-[#070914] font-bold border border-[#FFE19A]/40 shadow-[0_6px_22px_-6px_rgba(232,189,100,0.55)]',
  secondary:
    'bg-[#141D32] hover:bg-[#1C2844] text-[#F5F6FA] border border-white/12',
  danger:
    'bg-[#FF526A]/15 hover:bg-[#FF526A]/25 text-[#FF8A9B] border border-[#FF526A]/35',
  ghost:
    'bg-transparent hover:bg-white/6 text-[#A0A9BC] hover:text-[#F5F6FA] border border-transparent',
  icon:
    'bg-[#141D32]/90 hover:bg-[#1C2844] text-[#F5F6FA] border border-white/10',
};

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'min-h-[38px] px-3 text-xs rounded-lg gap-1.5',
  md: 'min-h-[44px] px-4 text-sm rounded-xl gap-2',
  lg: 'min-h-[48px] px-5 text-sm font-semibold rounded-xl gap-2',
};

export function PremiumButton({
  variant = 'secondary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: PremiumButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <button
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center font-medium transition-all duration-150 select-none cursor-pointer active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#32D5F5] ${VARIANT_CLASSES[variant]} ${variant === 'icon' ? 'min-w-[40px] min-h-[40px] p-2 rounded-xl' : SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}
