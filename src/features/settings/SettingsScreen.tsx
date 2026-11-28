import { useState, type FormEvent } from 'react';
import { Check, Settings, SlidersHorizontal } from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import { getSupabaseClient } from '../../lib/supabase';
import type { Item, Shop } from '../../types/database';

interface SettingsScreenProps {
  shop: Shop;
  items: Item[];
  onShopUpdated: (shop: Shop) => void;
  onItemsUpdated: () => void;
}

export function SettingsScreen({
  shop,
  items,
  onShopUpdated,
  onItemsUpdated,
}: SettingsScreenProps) {
  const [name, setName] = useState(shop.name);
  const [upiId, setUpiId] = useState(shop.upi_id ?? '');
  const [language, setLanguage] = useState(shop.language);
  const [thresholds, setThresholds] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((i) => [i.id, String(i.low_stock_threshold)])),
  );
  const [savingShop, setSavingShop] = useState(false);
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSaveShop = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const cleanName = name.trim();
    if (!cleanName) {
      setError('दुकान का नाम ज़रूरी है');
      return;
    }

    setSavingShop(true);
    try {
      const supabase = getSupabaseClient();
      const { data, error: updateError } = await supabase
        .from('shops')
        .update({
          name: cleanName,
          upi_id: upiId.trim() || null,
          language,
        })
        .eq('id', shop.id)
        .select('id, owner_id, name, language, upi_id, created_at')
        .single();

      if (updateError) throw updateError;
      onShopUpdated(data as Shop);
      setSuccess('दुकान की सेटिंग्स सेव हो गईं।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'सेटिंग्स सेव नहीं हुईं');
    } finally {
      setSavingShop(false);
    }
  };

  const handleSaveThreshold = async (item: Item) => {
    const raw = thresholds[item.id] ?? String(item.low_stock_threshold);
    const val = Number(raw);
    if (!Number.isFinite(val) || val < 0) {
      setError(`${item.name}: न्यूनतम सीमा 0 या अधिक होनी चाहिए`);
      return;
    }

    setError(null);
    setSuccess(null);
    setSavingItemId(item.id);
    try {
      const supabase = getSupabaseClient();
      const { error: updateError } = await supabase
        .from('items')
        .update({ low_stock_threshold: val })
        .eq('id', item.id)
        .eq('shop_id', shop.id);

      if (updateError) throw updateError;
      setSuccess(`${item.name} की कम-स्टॉक सीमा अपडेट हुई (${val} ${item.unit})`);
      onItemsUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'सीमा सेव नहीं हुई');
    } finally {
      setSavingItemId(null);
    }
  };

  return (
    <div className="space-y-4">
      {error ? <StatusBanner tone="error" title="त्रुटि" message={error} /> : null}
      {success ? <StatusBanner tone="success" title="सेव हुआ" message={success} /> : null}

      <section
        aria-label="Shop Settings"
        className="rounded-3xl border-2 border-stone-200 bg-white p-5 shadow-xs"
      >
        <div className="mb-4 flex items-center gap-2">
          <Settings className="h-6 w-6 text-teal-700" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-stone-900">
            दुकान सेटिंग्स (Settings)
          </h2>
        </div>

        <form onSubmit={handleSaveShop} className="space-y-3.5">
          <div>
            <label
              htmlFor="settings-shop-name"
              className="mb-1 block text-sm font-bold text-stone-700"
            >
              दुकान का नाम (Shop Name)
            </label>
            <input
              id="settings-shop-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2 text-base font-bold text-stone-900"
            />
          </div>

          <div>
            <label
              htmlFor="settings-upi-id"
              className="mb-1 block text-sm font-bold text-stone-700"
            >
              UPI ID (WhatsApp भुगतान लिंक के लिए)
            </label>
            <input
              id="settings-upi-id"
              type="text"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="sharmakirana@upi"
              className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2 text-base font-bold text-stone-900"
            />
          </div>

          <div>
            <label
              htmlFor="settings-language"
              className="mb-1 block text-sm font-bold text-stone-700"
            >
              भाषा (Language)
            </label>
            <select
              id="settings-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="min-h-12 w-full rounded-2xl border-2 border-stone-300 bg-white px-3.5 py-2 text-base font-bold text-stone-900"
            >
              <option value="hi">हिन्दी / Hinglish (Hindi)</option>
              <option value="en">English</option>
            </select>
          </div>

          <Button
            type="submit"
            loading={savingShop}
            icon={<Check className="h-5 w-5" aria-hidden="true" />}
          >
            सेटिंग्स सेव करें
          </Button>
        </form>
      </section>

      <section
        aria-label="Low Stock Threshold Settings"
        className="rounded-3xl border-2 border-stone-200 bg-white p-5 shadow-xs"
      >
        <div className="mb-3 flex items-center gap-2">
          <SlidersHorizontal className="h-5 w-5 text-teal-700" aria-hidden="true" />
          <h2 className="text-base font-extrabold text-stone-900">
            कम स्टॉक अलर्ट सीमा (Low-Stock Thresholds)
          </h2>
        </div>

        {items.length === 0 ? (
          <p className="text-sm font-semibold text-stone-500">
            अभी कोई सामान नहीं है।
          </p>
        ) : (
          <ul className="space-y-2.5">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-stone-50 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-stone-900">
                    {item.name}
                  </p>
                  <p className="text-xs font-semibold text-stone-500">
                    मौजूदा: {item.stock} {item.unit}
                  </p>
                </div>
                <input
                  type="number"
                  step="any"
                  min="0"
                  aria-label={`${item.name} threshold`}
                  value={thresholds[item.id] ?? String(item.low_stock_threshold)}
                  onChange={(e) =>
                    setThresholds((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  className="min-h-10 w-20 rounded-xl border border-stone-300 bg-white px-2 text-center text-sm font-extrabold"
                />
                <button
                  type="button"
                  disabled={savingItemId === item.id}
                  onClick={() => void handleSaveThreshold(item)}
                  className="min-h-10 rounded-xl bg-teal-700 px-3 text-xs font-extrabold text-white hover:bg-teal-800 disabled:opacity-55"
                >
                  {savingItemId === item.id ? '...' : 'सेव'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
