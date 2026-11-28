import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Keyboard, Mic, RefreshCw, RotateCcw, Send, Square, Volume2 } from 'lucide-react';
import { StatusBanner } from '../../components/StatusBanner';
import { EdgeFunctionCallError } from '../../lib/edgeFunctionError';
import type { ExtractionResult } from '../../types/database';
import { enqueueOfflineAudio } from '../offline/offlineQueueStore';
import { useAudioRecorder } from './useAudioRecorder';
import {
  transcribeShopAudio,
  type TranscribeAudioResult,
} from './whisperService';
import { extractEntryFromTranscript } from './extractService';
import { ExtractionPreviewCard } from './ExtractionPreviewCard';

interface VoiceRecordButtonProps {
  shopId: string;
  isOnline: boolean;
  hideExtractionPreview?: boolean;
  onTranscribed?: (result: TranscribeAudioResult) => void;
  onExtracted?: (extraction: ExtractionResult) => void;
  onOfflineQueued?: () => void;
}

const SAMPLE_PHRASES = [
  'रमेश को 2 किलो चावल उधार दिया',
  'चावल 50 किलो, खरीद 40, बेचना 48',
  'शर्मा जी ने 300 दिए',
];

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function VoiceRecordButton({
  shopId,
  isOnline,
  hideExtractionPreview = false,
  onTranscribed,
  onExtracted,
  onOfflineQueued,
}: VoiceRecordButtonProps) {
  const {
    status,
    error: recorderError,
    elapsedMs,
    recordedAudio,
    startRecording,
    stopRecording,
    clearRecording,
  } = useAudioRecorder();

  const [stage, setStage] = useState<'idle' | 'transcribing' | 'extracting' | 'saving_offline'>('idle');
  const [apiError, setApiError] = useState<string | null>(null);
  const [missingSecretHint, setMissingSecretHint] = useState<string | null>(null);
  const [showManualFallback, setShowManualFallback] = useState(false);
  const [manualText, setManualText] = useState('');
  const [result, setResult] = useState<TranscribeAudioResult | null>(null);
  const [extraction, setExtraction] = useState<ExtractionResult | null>(null);
  const [offlineSavedNotice, setOfflineSavedNotice] = useState<string | null>(null);
  const pendingUploadRef = useRef(false);
  const onTranscribedRef = useRef(onTranscribed);
  const onExtractedRef = useRef(onExtracted);
  const onOfflineQueuedRef = useRef(onOfflineQueued);
  onTranscribedRef.current = onTranscribed;
  onExtractedRef.current = onExtracted;
  onOfflineQueuedRef.current = onOfflineQueued;

  const captureApiError = (err: unknown, fallback: string) => {
    const message = err instanceof Error ? err.message : fallback;
    setApiError(message);

    if (err instanceof EdgeFunctionCallError) {
      if (err.code === 'missing_api_key' || err.code === 'insufficient_quota') {
        setMissingSecretHint(
          `npx supabase secrets set ${err.secretName}=...`,
        );
        setShowManualFallback(true);
        return;
      }
    }
    setMissingSecretHint(null);
  };

  const runExtraction = useCallback(
    async (transcriptText: string) => {
      if (!transcriptText.trim()) return;
      setStage('extracting');
      setApiError(null);
      setMissingSecretHint(null);
      try {
        const extracted = await extractEntryFromTranscript({
          shopId,
          transcript: transcriptText,
        });
        setResult((prev) =>
          prev ?? {
            transcript: transcriptText.trim(),
            language: 'hi',
            prompt_items_count: 0,
            audio_path: null,
          },
        );
        setExtraction(extracted.extraction);
        setShowManualFallback(false);
        onExtractedRef.current?.(extracted.extraction);
      } catch (err) {
        captureApiError(err, 'एंट्री समझी नहीं जा सकी (Extraction failed)');
      } finally {
        setStage('idle');
      }
    },
    [shopId],
  );

  // Automatically save offline to IndexedDB or run Whisper + Claude when online
  useEffect(() => {
    if (!pendingUploadRef.current || !recordedAudio) return;
    pendingUploadRef.current = false;

    let active = true;
    const runPipeline = async () => {
      setApiError(null);
      setMissingSecretHint(null);
      setExtraction(null);
      setOfflineSavedNotice(null);

      if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        setStage('saving_offline');
        try {
          await enqueueOfflineAudio({
            shopId,
            mode: 'normal',
            audioBlob: recordedAudio.blob,
            mimeType: recordedAudio.mimeType,
          });
          if (!active) return;
          setOfflineSavedNotice(
            'ऑफ़लाइन रिकॉर्डिंग सेव हो गई — इंटरनेट आने पर रिव्यू क्यू में सिंक होगी।',
          );
          onOfflineQueuedRef.current?.();
        } catch (err) {
          if (!active) return;
          setApiError(
            err instanceof Error
              ? err.message
              : 'ऑफ़लाइन ऑडियो सेव नहीं हो सका',
          );
        } finally {
          if (active) setStage('idle');
        }
        return;
      }

      setStage('transcribing');
      try {
        const res = await transcribeShopAudio({
          shopId,
          audioBlob: recordedAudio.blob,
          mimeType: recordedAudio.mimeType,
        });
        if (!active) return;
        setResult(res);
        onTranscribedRef.current?.(res);

        if (res.transcript.trim()) {
          setStage('extracting');
          const extracted = await extractEntryFromTranscript({
            shopId,
            transcript: res.transcript,
          });
          if (!active) return;
          setExtraction(extracted.extraction);
          onExtractedRef.current?.(extracted.extraction);
        }
      } catch (err) {
        if (!active) return;
        captureApiError(err, 'आवाज़ प्रोसेस नहीं हो सकी (Voice processing failed)');
        setShowManualFallback(true);
      } finally {
        if (active) setStage('idle');
      }
    };

    void runPipeline();
    return () => {
      active = false;
    };
  }, [isOnline, recordedAudio, shopId]);

  const processing = stage !== 'idle';

  const handleMicPress = () => {
    if (processing) return;

    if (status === 'recording') {
      pendingUploadRef.current = true;
      stopRecording();
      return;
    }

    pendingUploadRef.current = false;
    setResult(null);
    setExtraction(null);
    setOfflineSavedNotice(null);
    setApiError(null);
    setMissingSecretHint(null);
    setShowManualFallback(false);
    void startRecording();
  };

  const handleReset = () => {
    pendingUploadRef.current = false;
    clearRecording();
    setResult(null);
    setExtraction(null);
    setOfflineSavedNotice(null);
    setApiError(null);
    setMissingSecretHint(null);
    setShowManualFallback(false);
  };

  const handleManualSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!manualText.trim() || processing) return;
    void runExtraction(manualText);
  };

  const isRecording = status === 'recording';
  const isRequesting = status === 'requesting_permission';

  return (
    <section
      aria-label="Voice Recorder"
      className="rounded-3xl border-2 border-stone-200 bg-white p-6 shadow-sm"
    >
      <div className="flex flex-col items-center text-center">
        <div className="relative flex items-center justify-center">
          {isRecording ? (
            <span
              aria-hidden="true"
              className="absolute h-36 w-36 animate-ping rounded-full bg-red-400 opacity-35"
            />
          ) : null}

          <button
            type="button"
            onClick={handleMicPress}
            disabled={processing || isRequesting}
            aria-label={
              isRecording
                ? 'रिकॉर्डिंग रोकें (Stop Recording)'
                : 'बोलने के लिए माइक दबाएं (Start Recording)'
            }
            className={`relative flex h-32 w-32 flex-col items-center justify-center rounded-full border-4 text-white shadow-lg transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-4 disabled:cursor-not-allowed disabled:opacity-60 ${
              isRecording
                ? 'border-red-200 bg-red-600 hover:bg-red-700 focus-visible:ring-red-400'
                : 'border-teal-200 bg-teal-700 hover:bg-teal-800 focus-visible:ring-teal-500'
            }`}
          >
            {processing ? (
              <span
                aria-hidden="true"
                className="h-11 w-11 animate-spin rounded-full border-4 border-white border-t-transparent"
              />
            ) : isRecording ? (
              <Square className="h-11 w-11 fill-current" aria-hidden="true" />
            ) : (
              <Mic className="h-12 w-12" aria-hidden="true" />
            )}
          </button>
        </div>

        <p className="mt-4 text-xl font-extrabold text-stone-900">
          {isRequesting
            ? 'माइक चालू हो रहा है...'
            : isRecording
              ? `सुन रहे हैं... ${formatDuration(elapsedMs)}`
              : stage === 'saving_offline'
                ? 'ऑफ़लाइन सेव हो रहा है...'
                : stage === 'transcribing'
                  ? 'लिखा जा रहा है... (Whisper)'
                  : stage === 'extracting'
                    ? 'मतलब समझ रहे हैं... (Claude)'
                    : !isOnline
                      ? 'ऑफ़लाइन रिकॉर्डिंग तैयार है'
                      : 'बोलने के लिए दबाएं'}
        </p>
        <p className="mt-1 text-sm font-medium text-stone-600">
          {isRecording
            ? 'बोलने के बाद लाल बटन दबाएं (Tap to stop)'
            : !isOnline
              ? 'ऑफ़लाइन में भी बोलें — नेट आने पर अपने-आप सिंक होगा'
              : 'उदा: "रमेश को 2 किलो चावल उधार दिया"'}
        </p>
      </div>

      <div className="mt-5 space-y-3">
        {recorderError ? (
          <StatusBanner tone="error" title="माइक त्रुटि" message={recorderError} />
        ) : null}

        {offlineSavedNotice ? (
          <StatusBanner
            tone="success"
            title="लोकल सेव हुआ (IndexedDB)"
            message={offlineSavedNotice}
          />
        ) : null}

        {apiError ? (
          <div className="space-y-2">
            <StatusBanner
              tone="error"
              title="AI सेवा त्रुटि (API Key / Service)"
              message={apiError}
            />
            {missingSecretHint ? (
              <p className="rounded-xl bg-stone-900 px-3 py-2 font-mono text-xs text-stone-100">
                {missingSecretHint}
              </p>
            ) : null}
            {result?.transcript && !extraction ? (
              <button
                type="button"
                onClick={() => void runExtraction(result.transcript)}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-stone-300 bg-stone-50 px-4 py-2.5 text-base font-bold text-stone-900 hover:bg-stone-100"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                फिर से समझें (Retry Extraction)
              </button>
            ) : null}
          </div>
        ) : null}

        {showManualFallback ? (
          <form
            onSubmit={handleManualSubmit}
            className="space-y-2.5 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5"
          >
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-950">
              <Keyboard className="h-4 w-4" aria-hidden="true" />
              <span>लिखकर टेस्ट करें (Manual Transcript Fallback)</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_PHRASES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => setManualText(phrase)}
                  className="rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-xs font-bold text-amber-950 hover:bg-amber-100"
                >
                  {phrase}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder="हिंदी/Hinglish में लिखें..."
                aria-label="मैन्युअल ट्रांसक्रिप्ट"
                className="min-h-11 flex-1 rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold text-stone-900"
              />
              <button
                type="submit"
                disabled={processing || !manualText.trim()}
                aria-label="समझें (Extract)"
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-teal-700 px-3.5 text-xs font-extrabold text-white hover:bg-teal-800 disabled:opacity-55"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                समझें
              </button>
            </div>
          </form>
        ) : null}

        {recordedAudio ? (
          <div className="rounded-2xl border-2 border-stone-200 bg-stone-50 p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-stone-600">
              <span className="flex items-center gap-1.5">
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                रिकॉर्ड किया गया ऑडियो ({formatDuration(recordedAudio.durationMs)})
              </span>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-stone-700 hover:bg-stone-200"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                साफ़ करें
              </button>
            </div>
            <audio
              controls
              src={recordedAudio.previewUrl}
              className="w-full"
              aria-label="Recorded audio playback"
            />
          </div>
        ) : null}

        {result ? (
          <div
            role="status"
            className="rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-4 text-emerald-950"
          >
            <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
              आपने कहा (Transcript · {result.prompt_items_count} items context)
            </p>
            <p className="mt-1.5 text-lg font-bold leading-snug">
              “{result.transcript || '(कोई शब्द नहीं मिला)'}”
            </p>
          </div>
        ) : null}

        {extraction && !hideExtractionPreview ? (
          <ExtractionPreviewCard extraction={extraction} />
        ) : null}
      </div>
    </section>
  );
}
