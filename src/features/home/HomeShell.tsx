import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ClipboardCheck,
  Download,
  HardDrive,
  IndianRupee,
  LogOut,
  Mic,
  Package,
  RefreshCw,
  Settings,
  Users,
  Volume2,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { speakHindi } from '../../lib/speech';
import { getSupabaseClient } from '../../lib/supabase';
import type {
  BillWarning,
  Customer,
  ExtractionResult,
  Item,
} from '../../types/database';
import { useAuth } from '../auth/useAuth';
import { listShopAudioCount } from '../auth/authService';
import {
  buildUdhaarReadbackText,
  fetchShopCustomers,
  findMatchingCustomers,
} from '../customers/customerService';
import { CustomersScreen } from '../customers/CustomersScreen';
import { UdhaarConfirmCard } from '../customers/UdhaarConfirmCard';
import { DashboardScreen } from '../dashboard/DashboardScreen';
import { listOfflineQueue } from '../offline/offlineQueueStore';
import { syncOfflineAudioQueue } from '../offline/offlineSyncService';
import { SettingsScreen } from '../settings/SettingsScreen';
import {
  buildStockReadbackText,
  createStockDraftFromExtraction,
  fetchShopItems,
  getLowStockItems,
} from '../inventory/inventoryService';
import { InventoryScreen } from '../inventory/InventoryScreen';
import { StockConfirmCard } from '../inventory/StockConfirmCard';
import {
  executeVoiceQuery,
  fetchEndOfDaySummary,
  type VoiceQueryAnswer,
} from '../queries/voiceQueryService';
import { VoiceQueryCard } from '../queries/VoiceQueryCard';
import { ReviewQueueScreen } from '../rush/ReviewQueueScreen';
import { RushModePanel } from '../rush/RushModePanel';
import {
  calculatePendingRushSummary,
  fetchPendingRushEntries,
  type RushStagingEntry,
} from '../rush/rushService';
import { BulkModePanel } from '../sales/BulkModePanel';
import { ExpenseConfirmCard } from '../sales/ExpenseConfirmCard';
import { NormalConfirmCard } from '../sales/NormalConfirmCard';
import {
  buildSaleReadbackText,
  createQuickTapSaleDraft,
  createSaleDraftFromExtraction,
  type SaleDraft,
} from '../sales/normalModeService';
import { QuickTapItems } from '../sales/QuickTapItems';
import { VoiceRecordButton } from '../voice/VoiceRecordButton';

type HomeTab = 'home' | 'review' | 'inventory' | 'customers' | 'dashboard' | 'settings';
type RecordingModeTab = 'normal' | 'bulk' | 'rush';

interface TodaySnapshot {
  salesTotal: number;
  billsCount: number;
  audioFiles: number;
}

export function HomeShell({ isOnline }: { isOnline: boolean }) {
  const { shop, user, setShop, signOut } = useAuth();
  const { canInstall, promptInstall } = usePwaInstall();
  const [activeTab, setActiveTab] = useState<HomeTab>('home');
  const [recordingMode, setRecordingMode] = useState<RecordingModeTab>('normal');
  const [items, setItems] = useState<Item[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [pendingRushEntries, setPendingRushEntries] = useState<RushStagingEntry[]>([]);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [snapshot, setSnapshot] = useState<TodaySnapshot>({
    salesTotal: 0,
    billsCount: 0,
    audioFiles: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeExtraction, setActiveExtraction] = useState<ExtractionResult | null>(null);
  const [quickTapDraft, setQuickTapDraft] = useState<SaleDraft | null>(null);
  const [queryAnswer, setQueryAnswer] = useState<VoiceQueryAnswer | null>(null);
  const [queryLoading, setQueryLoading] = useState(false);
  const [actionToast, setActionToast] = useState<{
    title: string;
    message?: string;
    warnings?: BillWarning[];
  } | null>(null);

  const loadSnapshot = useCallback(async () => {
    if (!shop) return;
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);

      const [shopItems, shopCustomers, rushEntries, offlineQueue, billsRes, audioFiles] =
        await Promise.all([
          fetchShopItems(shop.id),
          fetchShopCustomers(shop.id),
          fetchPendingRushEntries(shop.id),
          listOfflineQueue(shop.id),
          supabase
            .from('bills')
            .select('total')
            .eq('shop_id', shop.id)
            .gte('created_at', startOfDay.toISOString()),
          listShopAudioCount(shop.id),
        ]);

      if (billsRes.error) throw billsRes.error;

      const todayRows = (billsRes.data ?? []) as Array<{ total: number | string }>;
      const salesTotal = Number(
        todayRows.reduce((sum, row) => sum + Number(row.total), 0).toFixed(2),
      );

      setItems(shopItems);
      setCustomers(shopCustomers);
      setPendingRushEntries(rushEntries);
      setOfflineQueueCount(offlineQueue.length);
      setSnapshot({
        salesTotal,
        billsCount: todayRows.length,
        audioFiles,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'डेटाबेस से जुड़ने में त्रुटि');
    } finally {
      setLoading(false);
    }
  }, [shop]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const handleSyncOfflineQueue = useCallback(async () => {
    if (!shop || !isOnline || syncingOffline) return;
    setSyncingOffline(true);
    try {
      const res = await syncOfflineAudioQueue({
        shopId: shop.id,
        items,
        customers,
      });
      if (res.syncedCount > 0) {
        setActionToast({
          title: `${res.syncedCount} ऑफ़लाइन रिकॉर्डिंग सिंक हो गईं`,
          message: 'कृपया रिव्यू क्यू में जांच कर पक्का करें।',
        });
      }
      await loadSnapshot();
    } finally {
      setSyncingOffline(false);
    }
  }, [customers, isOnline, items, loadSnapshot, shop, syncingOffline]);

  useEffect(() => {
    if (isOnline && offlineQueueCount > 0 && !syncingOffline) {
      void handleSyncOfflineQueue();
    }
  }, [handleSyncOfflineQueue, isOnline, offlineQueueCount, syncingOffline]);

  const lowStockItems = useMemo(() => getLowStockItems(items), [items]);
  const pendingRushSummary = useMemo(
    () => calculatePendingRushSummary(pendingRushEntries, items),
    [items, pendingRushEntries],
  );

  const stockDraft = useMemo(() => {
    if (!activeExtraction || activeExtraction.intent !== 'add_stock') return null;
    return createStockDraftFromExtraction(activeExtraction, items);
  }, [activeExtraction, items]);

  const directUdhaarConfig = useMemo(() => {
    if (!activeExtraction) return null;
    if (activeExtraction.intent === 'udhaar_received') {
      return {
        kind: 'udhaar_received' as const,
        spokenCustomerName: activeExtraction.customer_name,
        initialAmount: activeExtraction.amount,
      };
    }
    if (
      activeExtraction.intent === 'sale' &&
      activeExtraction.payment_method === 'udhaar' &&
      activeExtraction.items.length === 0
    ) {
      return {
        kind: 'udhaar_given' as const,
        spokenCustomerName: activeExtraction.customer_name,
        initialAmount: activeExtraction.amount,
      };
    }
    return null;
  }, [activeExtraction]);

  const saleDraft = useMemo(() => {
    if (quickTapDraft) return quickTapDraft;
    if (
      !activeExtraction ||
      activeExtraction.intent !== 'sale' ||
      activeExtraction.items.length === 0
    ) {
      return null;
    }
    return createSaleDraftFromExtraction(activeExtraction, items, customers);
  }, [activeExtraction, customers, items, quickTapDraft]);

  const expenseExtraction = useMemo(() => {
    if (!activeExtraction || activeExtraction.intent !== 'expense') return null;
    return activeExtraction;
  }, [activeExtraction]);

  const isHandledByActiveCard = Boolean(
    stockDraft ||
      directUdhaarConfig ||
      saleDraft ||
      expenseExtraction ||
      queryAnswer ||
      activeExtraction?.intent === 'query',
  );

  const handleModeSwitch = (nextMode: RecordingModeTab) => {
    if (recordingMode === 'rush' && nextMode !== 'rush' && pendingRushEntries.length > 0) {
      setRecordingMode(nextMode);
      setActiveTab('review');
      return;
    }
    setRecordingMode(nextMode);
  };

  const handleRunEodSummary = async () => {
    if (!shop) return;
    setQueryLoading(true);
    setError(null);
    setActiveExtraction(null);
    setQuickTapDraft(null);
    try {
      const summary = await fetchEndOfDaySummary(shop.id, customers);
      setQueryAnswer(summary);
      speakHindi(summary.spokenText);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'हिसाब लोड नहीं हुआ');
    } finally {
      setQueryLoading(false);
    }
  };

  const handleExtracted = useCallback(
    async (extraction: ExtractionResult) => {
      if (!shop) return;
      setActionToast(null);
      setQuickTapDraft(null);
      setQueryAnswer(null);
      setActiveExtraction(extraction);

      if (extraction.intent === 'add_stock') {
        const draft = createStockDraftFromExtraction(extraction, items);
        if (draft) {
          speakHindi(buildStockReadbackText(draft));
        }
      } else if (extraction.intent === 'udhaar_received') {
        const matches = findMatchingCustomers(customers, extraction.customer_name);
        speakHindi(
          buildUdhaarReadbackText({
            kind: 'udhaar_received',
            customerName:
              matches.length === 1 ? matches[0].name : extraction.customer_name,
            amount: extraction.amount ?? 0,
            ambiguousNames:
              matches.length > 1 ? matches.map((c) => c.name) : undefined,
          }),
        );
      } else if (
        extraction.intent === 'sale' &&
        extraction.payment_method === 'udhaar' &&
        extraction.items.length === 0
      ) {
        const matches = findMatchingCustomers(customers, extraction.customer_name);
        speakHindi(
          buildUdhaarReadbackText({
            kind: 'udhaar_given',
            customerName:
              matches.length === 1 ? matches[0].name : extraction.customer_name,
            amount: extraction.amount ?? 0,
            ambiguousNames:
              matches.length > 1 ? matches.map((c) => c.name) : undefined,
          }),
        );
      } else if (extraction.intent === 'sale') {
        const draft = createSaleDraftFromExtraction(extraction, items, customers);
        speakHindi(buildSaleReadbackText(draft, customers));
      } else if (extraction.intent === 'expense') {
        speakHindi(`${extraction.amount ?? ''} रुपये का खर्च, ठीक है?`.trim());
      } else if (extraction.intent === 'query') {
        setQueryLoading(true);
        try {
          const answer = await executeVoiceQuery(
            shop.id,
            extraction,
            items,
            customers,
          );
          setQueryAnswer(answer);
          speakHindi(answer.spokenText);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'सवाल का उत्तर नहीं मिला');
        } finally {
          setQueryLoading(false);
        }
      }
    },
    [customers, items, shop],
  );

  if (!shop) return null;

  return (
    <main className="mx-auto min-h-screen w-full max-w-md px-4 py-6 pb-24">
      <header className="mb-4 flex items-center justify-between gap-3 rounded-3xl border-2 border-stone-200 bg-white p-4 shadow-sm">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-extrabold text-stone-900">{shop.name}</h1>
          <p className="truncate text-sm font-medium text-stone-600">
            {user?.email ?? user?.phone ?? 'दुकानदार'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs font-extrabold ${
              isOnline ? 'bg-emerald-100 text-emerald-900' : 'bg-orange-100 text-orange-900'
            }`}
          >
            {isOnline ? 'ऑनलाइन' : 'ऑफ़लाइन'}
          </span>
          <button
            type="button"
            onClick={() =>
              setActiveTab((prev) => (prev === 'settings' ? 'home' : 'settings'))
            }
            aria-label="सेटिंग्स (Settings)"
            className={`flex min-h-11 min-w-11 items-center justify-center rounded-2xl border-2 transition-colors ${
              activeTab === 'settings'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
            }`}
          >
            <Settings className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Primary Screen Switcher */}
      <nav
        aria-label="Primary Navigation"
        className="mb-4 grid grid-cols-5 gap-1 rounded-2xl bg-stone-200/75 p-1.5"
      >
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition-colors ${
            activeTab === 'home'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-stone-700 hover:text-stone-900'
          }`}
        >
          <Mic className="h-4 w-4" aria-hidden="true" />
          <span>बोलें</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('review')}
          className={`relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition-colors ${
            activeTab === 'review'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-stone-700 hover:text-stone-900'
          }`}
        >
          <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
          <span>रिव्यू ({pendingRushEntries.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('inventory')}
          className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition-colors ${
            activeTab === 'inventory'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-stone-700 hover:text-stone-900'
          }`}
        >
          <Package className="h-4 w-4" aria-hidden="true" />
          <span>स्टॉक ({items.length})</span>
          {lowStockItems.length > 0 ? (
            <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-extrabold text-white">
              {lowStockItems.length} कम
            </span>
          ) : null}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('customers')}
          className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition-colors ${
            activeTab === 'customers'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-stone-700 hover:text-stone-900'
          }`}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          <span>ग्राहक ({customers.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition-colors ${
            activeTab === 'dashboard'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-stone-700 hover:text-stone-900'
          }`}
        >
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          <span>हिसाब</span>
        </button>
      </nav>

      <div className="space-y-4">
        {canInstall ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-teal-300 bg-teal-50 px-4 py-3">
            <p className="text-sm font-extrabold text-teal-950">
              फ़ोन पर ऐप इंस्टॉल करें (Offline Ready)
            </p>
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-teal-800"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              इंस्टॉल करें
            </button>
          </div>
        ) : null}

        {!isOnline ? (
          <StatusBanner
            tone="offline"
            title="इंटरनेट बंद है (Offline)"
            message="आप रिकॉर्डिंग जारी रख सकते हैं — ऑडियो फ़ोन में सेव होगा और नेट आने पर सिंक होगा।"
          />
        ) : null}

        {offlineQueueCount > 0 ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
            <p className="text-sm font-extrabold">
              {offlineQueueCount} ऑफ़लाइन रिकॉर्डिंग सिंक के लिए बाकी
            </p>
            {isOnline ? (
              <button
                type="button"
                disabled={syncingOffline}
                onClick={() => void handleSyncOfflineQueue()}
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-amber-800 disabled:opacity-55"
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncingOffline ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {syncingOffline ? 'सिंक...' : 'सिंक करें'}
              </button>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <StatusBanner tone="error" title="डेटा लोड नहीं हुआ" message={error} />
        ) : null}

        {activeTab === 'home' ? (
          <>
            {/* Three Recording Modes Switcher */}
            <div
              role="tablist"
              aria-label="Recording Modes"
              className="grid grid-cols-3 gap-2 rounded-2xl border-2 border-stone-200 bg-white p-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={recordingMode === 'normal'}
                onClick={() => handleModeSwitch('normal')}
                className={`min-h-11 rounded-xl px-2 py-2 text-sm font-extrabold transition-colors ${
                  recordingMode === 'normal'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                सामान्य (Normal)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={recordingMode === 'bulk'}
                onClick={() => handleModeSwitch('bulk')}
                className={`min-h-11 rounded-xl px-2 py-2 text-sm font-extrabold transition-colors ${
                  recordingMode === 'bulk'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                थोक (Bulk)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={recordingMode === 'rush'}
                onClick={() => handleModeSwitch('rush')}
                className={`min-h-11 rounded-xl px-2 py-2 text-sm font-extrabold transition-colors ${
                  recordingMode === 'rush'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                भीड़ (Rush)
              </button>
            </div>

            {actionToast ? (
              <div className="space-y-2">
                <StatusBanner
                  tone="success"
                  title={actionToast.title}
                  message={actionToast.message}
                />
                {actionToast.warnings && actionToast.warnings.length > 0 ? (
                  <StatusBanner
                    tone="warning"
                    title="स्टॉक/भाव चेतावनी (Warnings)"
                    message={actionToast.warnings
                      .map((w) =>
                        w.type === 'negative_stock'
                          ? `${w.item_name}: स्टॉक 0 से कम (${w.stock})`
                          : w.type === 'low_stock'
                            ? `${w.item_name}: कम स्टॉक (${w.stock})`
                            : `${w.item_name}: खरीद भाव ₹${w.cost_price} से कम पर बेचा (₹${w.unit_price})`,
                      )
                      .join(' · ')}
                  />
                ) : null}
              </div>
            ) : null}

            {recordingMode === 'rush' ? (
              <RushModePanel
                shopId={shop.id}
                items={items}
                customers={customers}
                pendingCount={pendingRushSummary.count + offlineQueueCount}
                onEntryCaptured={() => void loadSnapshot()}
                onFinishRush={() => {
                  setRecordingMode('normal');
                  setActiveTab('review');
                }}
              />
            ) : recordingMode === 'bulk' ? (
              <BulkModePanel
                shopId={shop.id}
                items={items}
                customers={customers}
                isOnline={isOnline}
                onBillConfirmed={(result) => {
                  setActionToast({
                    title: `थोक बिल सेव हो गया — ₹${result.total}`,
                    message:
                      result.payment_method === 'udhaar'
                        ? 'उधार खाते में जोड़ दिया गया और स्टॉक घट गया।'
                        : 'बिक्री दर्ज हो गई और स्टॉक अपडेट हो गया।',
                    warnings: result.warnings,
                  });
                  void loadSnapshot();
                }}
              />
            ) : (
              <>
                <VoiceRecordButton
                  shopId={shop.id}
                  isOnline={isOnline}
                  hideExtractionPreview={isHandledByActiveCard}
                  onTranscribed={() => {
                    void loadSnapshot();
                  }}
                  onExtracted={(ext) => void handleExtracted(ext)}
                  onOfflineQueued={() => void loadSnapshot()}
                />

                {saleDraft ? (
                  <NormalConfirmCard
                    shopId={shop.id}
                    draft={saleDraft}
                    items={items}
                    customers={customers}
                    isOnline={isOnline}
                    onConfirmed={(result) => {
                      setActiveExtraction(null);
                      setQuickTapDraft(null);
                      setActionToast({
                        title: `बिल सेव हो गया — ₹${result.total}`,
                        message:
                          result.payment_method === 'udhaar'
                            ? 'उधार खाते में जोड़ दिया गया और स्टॉक घट गया।'
                            : 'बिक्री दर्ज हो गई और स्टॉक अपडेट हो गया।',
                        warnings: result.warnings,
                      });
                      void loadSnapshot();
                    }}
                    onCorrected={(updatedExtraction) => {
                      void handleExtracted(updatedExtraction);
                    }}
                    onCancel={() => {
                      setActiveExtraction(null);
                      setQuickTapDraft(null);
                    }}
                  />
                ) : null}

                {directUdhaarConfig ? (
                  <UdhaarConfirmCard
                    shopId={shop.id}
                    kind={directUdhaarConfig.kind}
                    spokenCustomerName={directUdhaarConfig.spokenCustomerName}
                    initialAmount={directUdhaarConfig.initialAmount}
                    customers={customers}
                    onConfirmed={({ kind, customerName, result }) => {
                      setActiveExtraction(null);
                      setActionToast({
                        title:
                          kind === 'udhaar_received'
                            ? `${customerName}: उधार जमा हुआ`
                            : `${customerName}: उधार लिखा गया`,
                        message: `नया बाकी: ₹${result.new_balance}`,
                      });
                      void loadSnapshot();
                    }}
                    onCustomerCreated={() => void loadSnapshot()}
                    onCancel={() => setActiveExtraction(null)}
                  />
                ) : null}

                {expenseExtraction ? (
                  <ExpenseConfirmCard
                    shopId={shop.id}
                    extraction={expenseExtraction}
                    onConfirmed={(result) => {
                      setActiveExtraction(null);
                      setActionToast({
                        title: `खर्च सेव हुआ — ₹${result.amount}`,
                        message: `विवरण: ${result.category}`,
                      });
                      void loadSnapshot();
                    }}
                    onCancel={() => setActiveExtraction(null)}
                  />
                ) : null}

                {stockDraft ? (
                  <StockConfirmCard
                    shopId={shop.id}
                    draft={stockDraft}
                    onConfirmed={({ result, item, createdNewItem }) => {
                      setActiveExtraction(null);
                      setActionToast({
                        title: 'स्टॉक अपडेट हुआ',
                        message: createdNewItem
                          ? `${item.name} नया सामान जुड़ गया (${result.new_stock} ${item.unit})`
                          : `${item.name}: नया स्टॉक ${result.new_stock} ${item.unit}`,
                      });
                      void loadSnapshot();
                    }}
                    onCancel={() => setActiveExtraction(null)}
                  />
                ) : null}

                {queryLoading ? (
                  <div className="rounded-3xl border-2 border-teal-200 bg-teal-50 p-4 text-center text-sm font-extrabold text-teal-900">
                    हिसाब निकाल रहे हैं...
                  </div>
                ) : null}

                {queryAnswer ? <VoiceQueryCard answer={queryAnswer} /> : null}

                <button
                  type="button"
                  onClick={() => void handleRunEodSummary()}
                  disabled={queryLoading}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-teal-700 bg-teal-50 px-4 py-3 text-base font-extrabold text-teal-900 hover:bg-teal-100 disabled:opacity-55"
                >
                  <Volume2 className="h-5 w-5" aria-hidden="true" />
                  आज का पूरा हिसाब सुनें (EOD Summary)
                </button>

                {/* Quick-Tap Fallback for Top 8 Items */}
                <QuickTapItems
                  items={items}
                  onSelect={(item) => {
                    setActionToast(null);
                    setActiveExtraction(null);
                    setQueryAnswer(null);
                    const draft = createQuickTapSaleDraft(item);
                    setQuickTapDraft(draft);
                    speakHindi(buildSaleReadbackText(draft, customers));
                  }}
                />

                {lowStockItems.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('inventory')}
                    className="flex w-full items-start gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-left text-amber-950 hover:bg-amber-100"
                  >
                    <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-base font-extrabold">
                        कम स्टॉक अलर्ट: {lowStockItems.length} सामान खत्म होने वाले हैं
                      </p>
                      <p className="mt-0.5 text-sm font-semibold opacity-90">
                        {lowStockItems.map((i) => i.name).join(', ')}
                      </p>
                    </div>
                  </button>
                ) : null}

                {/* Today's Snapshot */}
                <section
                  aria-label="Shop Database Summary"
                  className="grid grid-cols-2 gap-3"
                >
                  <div className="rounded-2xl border-2 border-stone-200 bg-white p-4 text-center">
                    <IndianRupee className="mx-auto mb-1 h-6 w-6 text-teal-700" aria-hidden="true" />
                    <p className="text-2xl font-extrabold text-stone-900">
                      {loading ? '—' : `₹${snapshot.salesTotal}`}
                    </p>
                    <p className="text-xs font-bold text-stone-600">
                      आज की बिक्री ({snapshot.billsCount} बिल)
                    </p>
                    {pendingRushSummary.count > 0 ? (
                      <p className="mt-1 text-[11px] font-extrabold text-amber-700">
                        ₹{pendingRushSummary.estimatedSales} सत्यापन बाकी
                      </p>
                    ) : null}
                  </div>

                  <div className="rounded-2xl border-2 border-stone-200 bg-white p-4 text-center">
                    <Package className="mx-auto mb-1 h-6 w-6 text-teal-700" aria-hidden="true" />
                    <p className="text-2xl font-extrabold text-stone-900">
                      {loading ? '—' : items.length}
                    </p>
                    <p className="text-xs font-bold text-stone-600">सामान (Items)</p>
                  </div>

                  <div className="rounded-2xl border-2 border-stone-200 bg-white p-4 text-center">
                    <Users className="mx-auto mb-1 h-6 w-6 text-teal-700" aria-hidden="true" />
                    <p className="text-2xl font-extrabold text-stone-900">
                      {loading ? '—' : customers.length}
                    </p>
                    <p className="text-xs font-bold text-stone-600">ग्राहक (Customers)</p>
                  </div>

                  <div className="rounded-2xl border-2 border-stone-200 bg-white p-4 text-center">
                    <HardDrive className="mx-auto mb-1 h-6 w-6 text-teal-700" aria-hidden="true" />
                    <p className="text-2xl font-extrabold text-stone-900">
                      {loading ? '—' : snapshot.audioFiles}
                    </p>
                    <p className="text-xs font-bold text-stone-600">ऑडियो (Audio)</p>
                  </div>
                </section>
              </>
            )}
          </>
        ) : activeTab === 'review' ? (
          <ReviewQueueScreen
            shopId={shop.id}
            entries={pendingRushEntries}
            items={items}
            customers={customers}
            loading={loading}
            error={error}
            onRefresh={() => void loadSnapshot()}
          />
        ) : activeTab === 'inventory' ? (
          <InventoryScreen
            shopId={shop.id}
            items={items}
            loading={loading}
            error={error}
            onRefresh={() => void loadSnapshot()}
          />
        ) : activeTab === 'customers' ? (
          <CustomersScreen
            shop={shop}
            customers={customers}
            loading={loading}
            error={error}
            onRefresh={() => void loadSnapshot()}
            onOpenSettings={() => setActiveTab('settings')}
          />
        ) : activeTab === 'dashboard' ? (
          <DashboardScreen
            shopId={shop.id}
            items={items}
            customers={customers}
            pendingRushEntries={pendingRushEntries}
            onOpenReview={() => setActiveTab('review')}
            onOpenInventory={() => setActiveTab('inventory')}
          />
        ) : (
          <SettingsScreen
            shop={shop}
            items={items}
            onShopUpdated={(updated) => setShop(updated)}
            onItemsUpdated={() => void loadSnapshot()}
          />
        )}

        <Button
          variant="outline"
          onClick={() => void signOut()}
          icon={<LogOut className="h-5 w-5" aria-hidden="true" />}
        >
          लॉगआउट करें (Sign Out)
        </Button>
      </div>
    </main>
  );
}
