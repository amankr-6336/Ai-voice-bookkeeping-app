import { MessageSquareQuote, Volume2 } from 'lucide-react';
import { speakHindi } from '../../lib/speech';
import type { VoiceQueryAnswer } from './voiceQueryService';

export function VoiceQueryCard({ answer }: { answer: VoiceQueryAnswer }) {
  return (
    <section
      aria-label="Voice Query Answer"
      role="status"
      className="rounded-3xl border-2 border-teal-300 bg-teal-50 p-5 text-stone-900"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <MessageSquareQuote
            className="h-6 w-6 shrink-0 text-teal-800"
            aria-hidden="true"
          />
          <h2 className="text-lg font-extrabold text-teal-950">{answer.headline}</h2>
        </div>

        <button
          type="button"
          onClick={() => speakHindi(answer.spokenText)}
          aria-label="उत्तर सुनें (Speak Answer)"
          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-extrabold text-teal-800 shadow-xs hover:bg-teal-100"
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          सुनें
        </button>
      </div>

      <p className="mt-2 text-base font-bold text-teal-900">{answer.spokenText}</p>

      {answer.rows.length > 0 ? (
        <dl className="mt-3 space-y-2">
          {answer.rows.map((row, idx) => (
            <div
              key={`${row.label}-${idx}`}
              className="flex items-center justify-between rounded-2xl border border-teal-200 bg-white px-3.5 py-2 text-sm"
            >
              <dt className="font-bold text-stone-700">{row.label}</dt>
              <dd className="font-extrabold text-stone-900">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}
