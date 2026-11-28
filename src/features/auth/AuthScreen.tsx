import { useState, type FormEvent } from 'react';
import { LogIn, Mail, Phone, Sparkles, Store, UserPlus } from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import {
  sendPhoneOtp,
  signInWithEmail,
  signUpWithEmail,
  verifyPhoneOtp,
} from './authService';

type AuthChannel = 'email' | 'phone';
type AuthMode = 'signin' | 'signup';

export function AuthScreen() {
  const [channel, setChannel] = useState<AuthChannel>('email');
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleEmailSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        const result = await signUpWithEmail(email, password);
        if (!result.session) {
          setSuccessMessage('खाता बन गया! कृपया अपना ईमेल कन्फर्म करें। (Account created! Please check your email.)');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'लॉगिन में समस्या आई (Authentication failed)');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendOtp = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setSubmitting(true);

    try {
      await sendPhoneOtp(phone);
      setOtpSent(true);
      setSuccessMessage('आपके फ़ोन पर OTP भेजा गया है। (OTP sent to your phone.)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP नहीं भेजा जा सका (Failed to send OTP)');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setSubmitting(true);

    try {
      await verifyPhoneOtp(phone, otp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'गलत OTP (Invalid OTP)');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setSuccessMessage(null);
    setSubmitting(true);

    try {
      await signInWithEmail('demo@bolokhata.in', 'DemoUser123!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Demo login failed';
      setError(
        `${msg} — डेमो खाते के लिए पहले supabase/seed.sql चलाएं या नया खाता बनाएं।`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-8">
      <div className="rounded-3xl border-2 border-stone-200 bg-white p-6 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-700 text-white">
            <Store className="h-8 w-8" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-stone-900">बोलो खाता</h1>
            <p className="text-sm font-medium text-stone-600">
              दुकान का आसान वॉइस हिसाब
            </p>
          </div>
        </div>

        {/* Channel switcher: Email vs Phone */}
        <div className="mb-5 grid grid-cols-2 gap-2 rounded-2xl bg-stone-100 p-1.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={channel === 'email'}
            onClick={() => {
              setChannel('email');
              setError(null);
              setSuccessMessage(null);
            }}
            className={`flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 py-2 text-base font-bold transition-colors ${
              channel === 'email'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-stone-700 hover:text-stone-900'
            }`}
          >
            <Mail className="h-5 w-5" aria-hidden="true" />
            <span>ईमेल (Email)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={channel === 'phone'}
            onClick={() => {
              setChannel('phone');
              setError(null);
              setSuccessMessage(null);
            }}
            className={`flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 py-2 text-base font-bold transition-colors ${
              channel === 'phone'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-stone-700 hover:text-stone-900'
            }`}
          >
            <Phone className="h-5 w-5" aria-hidden="true" />
            <span>फ़ोन (OTP)</span>
          </button>
        </div>

        {error ? (
          <div className="mb-4">
            <StatusBanner tone="error" title="त्रुटि (Error)" message={error} />
          </div>
        ) : null}

        {successMessage ? (
          <div className="mb-4">
            <StatusBanner tone="success" title="सूचना" message={successMessage} />
          </div>
        ) : null}

        {channel === 'email' ? (
          <form onSubmit={handleEmailSubmit} className="space-y-4">
            <div>
              <label htmlFor="auth-email" className="mb-1.5 block text-base font-bold text-stone-800">
                ईमेल (Email)
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="shop@example.com"
                className="min-h-13 w-full rounded-2xl border-2 border-stone-300 px-4 py-3 text-lg text-stone-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="mb-1.5 block text-base font-bold text-stone-800">
                पासवर्ड (Password)
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="कम से कम 6 अक्षर"
                className="min-h-13 w-full rounded-2xl border-2 border-stone-300 px-4 py-3 text-lg text-stone-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <Button
              type="submit"
              loading={submitting}
              icon={
                mode === 'signin' ? (
                  <LogIn className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <UserPlus className="h-5 w-5" aria-hidden="true" />
                )
              }
            >
              {mode === 'signin' ? 'लॉगिन करें (Sign In)' : 'नया खाता बनाएं (Sign Up)'}
            </Button>

            <button
              type="button"
              onClick={() => {
                setMode(mode === 'signin' ? 'signup' : 'signin');
                setError(null);
                setSuccessMessage(null);
              }}
              className="min-h-12 w-full rounded-xl py-2 text-center text-base font-bold text-teal-800 hover:bg-teal-50"
            >
              {mode === 'signin'
                ? 'नए दुकानदार हैं? नया खाता बनाएं →'
                : 'पहले से खाता है? लॉगिन करें →'}
            </button>
          </form>
        ) : (
          <form onSubmit={otpSent ? handleVerifyOtp : handleSendOtp} className="space-y-4">
            <div>
              <label htmlFor="auth-phone" className="mb-1.5 block text-base font-bold text-stone-800">
                मोबाइल नंबर (Phone)
              </label>
              <input
                id="auth-phone"
                type="tel"
                required
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                disabled={otpSent}
                className="min-h-13 w-full rounded-2xl border-2 border-stone-300 px-4 py-3 text-lg text-stone-900 disabled:bg-stone-100 focus:border-teal-700 focus:outline-none"
              />
            </div>

            {otpSent ? (
              <div>
                <label htmlFor="auth-otp" className="mb-1.5 block text-base font-bold text-stone-800">
                  OTP कोड दर्ज करें
                </label>
                <input
                  id="auth-otp"
                  type="text"
                  inputMode="numeric"
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="6 अंकों का OTP"
                  className="min-h-13 w-full rounded-2xl border-2 border-stone-300 px-4 py-3 text-lg tracking-widest text-stone-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            ) : null}

            <Button type="submit" loading={submitting} icon={<Phone className="h-5 w-5" aria-hidden="true" />}>
              {otpSent ? 'OTP से लॉगिन करें' : 'OTP भेजें (Send OTP)'}
            </Button>

            {otpSent ? (
              <button
                type="button"
                onClick={() => {
                  setOtpSent(false);
                  setOtp('');
                  setError(null);
                  setSuccessMessage(null);
                }}
                className="min-h-12 w-full rounded-xl py-2 text-center text-base font-bold text-stone-700 hover:bg-stone-100"
              >
                नंबर बदलें (Change number)
              </button>
            ) : null}
          </form>
        )}

        <div className="mt-5 border-t border-stone-200 pt-4">
          <Button
            variant="outline"
            loading={submitting}
            onClick={() => void handleDemoLogin()}
            icon={<Sparkles className="h-5 w-5 text-teal-700" aria-hidden="true" />}
          >
            डेमो दुकान से लॉगिन करें (Demo Login)
          </Button>
        </div>
      </div>
    </main>
  );
}
