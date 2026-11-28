import { AlertTriangle, CheckCircle2, Info, WifiOff } from 'lucide-react';

export type BannerTone = 'error' | 'success' | 'warning' | 'info' | 'offline';

interface StatusBannerProps {
  tone: BannerTone;
  title: string;
  message?: string;
}

const TONE_STYLES: Record<BannerTone, string> = {
  error: 'border-red-300 bg-red-50 text-red-950',
  success: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  warning: 'border-amber-300 bg-amber-50 text-amber-950',
  info: 'border-teal-300 bg-teal-50 text-teal-950',
  offline: 'border-orange-400 bg-orange-50 text-orange-950',
};

export function StatusBanner({ tone, title, message }: StatusBannerProps) {
  const Icon =
    tone === 'offline'
      ? WifiOff
      : tone === 'success'
        ? CheckCircle2
        : tone === 'info'
          ? Info
          : AlertTriangle;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-2xl border-2 p-4 ${TONE_STYLES[tone]}`}
    >
      <Icon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-base font-bold leading-snug">{title}</p>
        {message ? <p className="mt-1 text-sm leading-relaxed opacity-90">{message}</p> : null}
      </div>
    </div>
  );
}
