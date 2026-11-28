import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-teal-700 text-white hover:bg-teal-800 active:bg-teal-900 focus-visible:ring-teal-600',
  secondary:
    'bg-stone-800 text-white hover:bg-stone-900 active:bg-black focus-visible:ring-stone-700',
  outline:
    'border-2 border-stone-300 bg-white text-stone-900 hover:bg-stone-100 active:bg-stone-200 focus-visible:ring-stone-500',
  danger:
    'bg-red-700 text-white hover:bg-red-800 active:bg-red-900 focus-visible:ring-red-600',
};

export function Button({
  variant = 'primary',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      type={props.type ?? 'button'}
      disabled={disabled || loading}
      className={`inline-flex min-h-13 w-full items-center justify-center gap-2.5 rounded-2xl px-5 py-3.5 text-lg font-bold tracking-tight transition-colors focus-visible:outline-none focus-visible:ring-4 disabled:cursor-not-allowed disabled:opacity-55 ${VARIANT_CLASSES[variant]} ${className}`}
      {...props}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : (
        icon
      )}
      <span>{children}</span>
    </button>
  );
}
