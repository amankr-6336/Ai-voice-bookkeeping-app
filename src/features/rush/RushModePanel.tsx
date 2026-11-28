import { useEffect, useRef, useState } from 'react';
import { ClipboardCheck, Mic, Timer } from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import type { Customer, Item } from '../../types/database';
import { useAudioRecorder } from '../voice/useAudioRecorder';
import { captureRushEntry } from './rushService';

interface RushModePanelProps {
  shopId: string;
  items: Item[];
  customers: Customer[];
  pendingCount: number;
  quietThresholdMs?: number;
  onEntryCaptured: () => void;
  onFinishRush: () => void;
}

const FIVE_MINUTES_MS = 5 * 60 * 1000;

export function RushModePanel({
  shopId,
  items,
  customers,
  pendingCount,
  quietThresholdMs = FIVE_MINUTES_MS,
  onEntryCaptured,
  onFinishRush,
}: RushModePanelProps) {
  const {
    status,
    error: recError,
    recordedAudio,
    startRecording,
    stopRecording,
  } = useAudioRecorder();

  const [lastActivityAt, setLastActivityAt] = useState<number>(() => Date.now());
  const [suggestReview, setSuggestReview] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const pendingSaveRef = useRef(false);
  const onCapturedRef = useRef(onEntryCaptured);
  onCapturedRef.current = onEntryCaptured;

  // Suggest opening Review Queue after ~5 quiet minutes with pending entries
  useEffect(() => {
    if (pendingCount === 0) {
      setSuggestReview(false);
      return;
    }

    const remaining = Math.max(0, lastActivityAt + quietThresholdMs - Date.now());
    const timer = window.setTimeout(() => {
      setSuggestReview(true);
    }, remaining);

    return () => window.clearTimeout(timer);
  }, [lastActivityAt, pendingCount, quietThresholdMs]);

  useEffect(() => {
    if (!pendingSaveRef.current || !recordedAudio) return;
    pendingSaveRef.current = false;

    const saveClip = async () => {
      setCaptureError(null);
      try {
        await captureRushEntry({
          shopId,
          audioBlob: recordedAudio.blob,
          mimeType: recordedAudio.mimeType,
          items,
          customers,
          onBackgroundUpdated: () => onCapturedRef.current(),
        });
        setLastActivityAt(Date.now());
        setSuggestReview(false);
        onCapturedRef.current();
      } catch (err) {
        setCaptureError(
          err instanceof Error ? err.message : 'रश रिकॉर्डिंग सेव नहीं हुई',
        );
      }
    };

    void saveClip();
  }, [customers, items, recordedAudio, shopId]);

  const handleHoldStart = () => {
    if (status === 'recording' || status === 'requesting_permission') return;
    pendingSaveRef.current = false;
    setCaptureError(null);
    setLastActivityAt(Date.now());
    setSuggestReview(false);
    void startRecording();
  };

  const handleReleaseStop = () => {
    if (status !== 'recording') return;
    pendingSaveRef.current = true;
    stopRecording();
  };

  const isRecording = status === 'recording';

  return (
    <section
      aria-label="Rush Mode Counter"
      className="flex flex-col items-center space-y-5 rounded-3xl border-2 border-stone-200 bg-white p-6 text-center shadow-sm"
    >
      <div className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-4 py-1.5 text-base font-extrabold text-amber-950">
        <span>{pendingCount} pending</span>
        <span>·</span>
        <span>{pendingCount} बाकी</span>
      </div>

      {suggestReview && pendingCount > 0 ? (
        <div className="w-full space-y-2 rounded-2xl border-2 border-teal-400 bg-teal-50 p-4 text-left">
          <div className="flex items-center gap-2 text-teal-950">
            <Timer className="h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="text-sm font-extrabold">
              भीड़ कम लग रही है — {pendingCount} एंट्री रिव्यू के लिए तैयार हैं।
            </p>
          </div>
          <Button onClick={onFinishRush}>रिव्यू क्यू खोलें (Open Review Queue)</Button>
        </div>
      ) : null}

      {recError || captureError ? (
        <div className="w-full text-left">
          <StatusBanner
            tone="error"
            title="त्रुटि"
            message={recError ?? captureError ?? ''}
          />
        </div>
      ) : null}

      {/* One Giant Hold-Speak-Release Mic Button */}
      <div className="relative flex items-center justify-center py-4">
        {isRecording ? (
          <span
            aria-hidden="true"
            className="absolute h-52 w-52 animate-ping rounded-full bg-red-400 opacity-35"
          />
        ) : null}

        <button
          type="button"
          onPointerDown={handleHoldStart}
          onPointerUp={handleReleaseStop}
          onPointerCancel={handleReleaseStop}
          onKeyDown={(e) => {
            if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
              e.preventDefault();
              handleHoldStart();
            }
          }}
          onKeyUp={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              handleReleaseStop();
            }
          }}
          aria-label="दबाकर बोलें और छोड़ें (Hold to speak, release to save)"
          className={`relative flex h-44 w-44 select-none flex-col items-center justify-center rounded-full border-4 text-white shadow-xl transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-4 ${
            isRecording
              ? 'border-red-200 bg-red-600 focus-visible:ring-red-400'
              : 'border-teal-200 bg-teal-700 hover:bg-teal-800 focus-visible:ring-teal-500'
          }`}
        >
          <Mic className="h-16 w-16" aria-hidden="true" />
          <span className="mt-2 text-sm font-extrabold">
            {isRecording ? 'बोलें... (छोड़ें)' : 'दबाकर बोलें'}
          </span>
        </button>
      </div>

      <p className="text-sm font-semibold text-stone-600">
        दबाकर रखें, बोलें, छोड़ें — बिना आवाज़ के बैकग्राउंड में सेव होगा।
      </p>

      <Button
        variant="secondary"
        onClick={onFinishRush}
        icon={<ClipboardCheck className="h-5 w-5" aria-hidden="true" />}
      >
        भीड़ मोड बंद करें · रिव्यू खोलें ({pendingCount})
      </Button>
    </section>
  );
}
