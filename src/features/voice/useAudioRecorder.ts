import { useCallback, useEffect, useRef, useState } from 'react';

export type RecorderStatus =
  | 'idle'
  | 'requesting_permission'
  | 'recording'
  | 'error';

export interface RecordedAudio {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  previewUrl: string;
}

const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];

export function selectSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') {
    return 'audio/webm';
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  for (const mime of PREFERRED_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'audio/webm';
}

export function getExtensionForMimeType(mimeType: string): string {
  if (mimeType.includes('mp4')) return 'm4a';
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('wav')) return 'wav';
  return 'webm';
}

export function useAudioRecorder() {
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [recordedAudio, setRecordedAudio] = useState<RecordedAudio | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const cleanupStream = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cleanupStream();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, [cleanupStream]);

  const clearRecording = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setRecordedAudio(null);
    setElapsedMs(0);
    setError(null);
    setStatus('idle');
  }, []);

  const startRecording = useCallback(async () => {
    setError(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setStatus('error');
      setError('इस ब्राउज़र में माइक रिकॉर्डिंग उपलब्ध नहीं है। (Audio recording is not supported in this browser.)');
      return;
    }

    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setRecordedAudio(null);
    setStatus('requesting_permission');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = selectSupportedAudioMimeType();
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        cleanupStream();
        setStatus('error');
        setError('रिकॉर्डिंग में समस्या आई। कृपया फिर से कोशिश करें। (Recording error.)');
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mimeType;
        const durationMs = Math.max(0, Date.now() - startedAtRef.current);
        const blob = new Blob(chunksRef.current, { type: finalMime });
        cleanupStream();

        if (blob.size === 0) {
          setStatus('error');
          setError('आवाज़ रिकॉर्ड नहीं हुई। कृपया थोड़ा तेज़ बोलें। (Empty recording.)');
          return;
        }

        const previewUrl = URL.createObjectURL(blob);
        previewUrlRef.current = previewUrl;
        setRecordedAudio({
          blob,
          mimeType: finalMime,
          durationMs,
          previewUrl,
        });
        setStatus('idle');
      };

      startedAtRef.current = Date.now();
      setElapsedMs(0);
      recorder.start(250);
      setStatus('recording');

      timerRef.current = window.setInterval(() => {
        setElapsedMs(Date.now() - startedAtRef.current);
      }, 200);
    } catch (err) {
      cleanupStream();
      setStatus('error');
      const message =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'माइक की अनुमति दें। (Please allow microphone access.)'
          : 'माइक चालू नहीं हो सका। (Could not access microphone.)';
      setError(message);
    }
  }, [cleanupStream]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  }, []);

  return {
    status,
    error,
    elapsedMs,
    recordedAudio,
    startRecording,
    stopRecording,
    clearRecording,
  };
}
