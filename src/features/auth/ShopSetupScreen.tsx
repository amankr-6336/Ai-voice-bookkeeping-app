import { useState, type FormEvent } from 'react';
import { LogOut, Store } from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import { useAuth } from './useAuth';
import { createOwnerShop } from './authService';

export function ShopSetupScreen() {
  const { user, setShop, signOut } = useAuth();
  const [name, setName] = useState('');
  const [language, setLanguage] = useState('hi');
  const [upiId, setUpiId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);

    try {
      const created = await createOwnerShop({
        ownerId: user.id,
        name,
        language,
        upiId,
      });
      setShop(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'दुकान सेव नहीं हो सकी');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-8">
      <div className="rounded-3xl border-2 border-stone-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-700 text-white">
            <Store className="h-8 w-8" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-stone-900">अपनी दुकान जोड़ें</h1>
            <p className="text-sm font-medium text-stone-600">Setup your shop details</p>
          </div>
        </div>

        {error ? (
          <div className="mb-4">
            <StatusBanner tone="error" title="त्रुटि" message={error} />
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="shop-name" className="mb-1.5 block text-base font-bold text-stone-800">
              दुकान का नाम (Shop Name)
            </label>
            <input
              id="shop-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="उदा. शर्मा किराना स्टोर"
              className="min-h-13 w-full rounded-2xl border-2 border-stone-300 px-4 py-3 text-lg text-stone-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="shop-language" className="mb-1.5 block text-base font-bold text-stone-800">
              भाषा (Language)
            </label>
            <select
              id="shop-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="min-h-13 w-full rounded-2xl border-2 border-stone-300 bg-white px-4 py-3 text-lg text-stone-900 focus:border-teal-700 focus:outline-none"
            >
              <option value="hi">हिन्दी / Hinglish (Hindi)</option>
              <option value="en">English</option>
            </select>
          </div>

          <div>
            <label htmlFor="shop-upi" className="mb-1.5 block text-base font-bold text-stone-800">
              UPI ID (वैकल्पिक / Optional)
            </label>
            <input
              id="shop-upi"
              type="text"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="shopname@upi"
              className="min-h-13 w-full rounded-2xl border-2 border-stone-300 px-4 py-3 text-lg text-stone-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <Button type="submit" loading={saving}>
            दुकान शुरू करें (Create Shop)
          </Button>
        </form>

        <div className="mt-4">
          <Button
            variant="outline"
            onClick={() => void signOut()}
            icon={<LogOut className="h-5 w-5" aria-hidden="true" />}
          >
            लॉगआउट (Sign Out)
          </Button>
        </div>
      </div>
    </main>
  );
}
