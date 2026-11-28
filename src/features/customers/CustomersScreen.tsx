import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  BookOpen,
  HandCoins,
  MessageCircle,
  Plus,
  Search,
  UserPlus,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import type {
  Customer,
  RecordUdhaarReceivedResult,
  Shop,
} from '../../types/database';
import { buildWhatsAppReminderUrl } from '../reminders/whatsappReminder';
import {
  createShopCustomer,
  fetchCustomerLedger,
  type CustomerLedgerRow,
} from './customerService';
import { UdhaarConfirmCard } from './UdhaarConfirmCard';

interface CustomersScreenProps {
  shop: Shop;
  customers: Customer[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenSettings?: () => void;
}

export function CustomersScreen({
  shop,
  customers,
  loading,
  error,
  onRefresh,
  onOpenSettings,
}: CustomersScreenProps) {
  const [search, setSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [ledgerRows, setLedgerRows] = useState<CustomerLedgerRow[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const [activeUdhaarAction, setActiveUdhaarAction] = useState<
    'udhaar_received' | 'udhaar_given' | null
  >(null);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  const totalOutstanding = useMemo(
    () =>
      Number(
        customers
          .reduce((sum, c) => sum + Math.max(0, c.balance), 0)
          .toFixed(2),
      ),
    [customers],
  );

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? customers.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (c.phone ?? '').toLowerCase().includes(q),
        )
      : [...customers];

    return list.sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
  }, [customers, search]);

  const loadLedger = useCallback(
    async (customerId: string) => {
      setLedgerLoading(true);
      setLedgerError(null);
      try {
        const rows = await fetchCustomerLedger(shop.id, customerId);
        setLedgerRows(rows);
      } catch (err) {
        setLedgerError(
          err instanceof Error ? err.message : 'खाता इतिहास लोड नहीं हुआ',
        );
      } finally {
        setLedgerLoading(false);
      }
    },
    [shop.id],
  );

  useEffect(() => {
    if (selectedCustomerId) {
      void loadLedger(selectedCustomerId);
    }
  }, [loadLedger, selectedCustomerId]);

  const handleAddCustomer = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    setAddingCustomer(true);
    try {
      const created = await createShopCustomer(shop.id, newName, newPhone);
      setNewName('');
      setNewPhone('');
      setShowAddForm(false);
      setSuccessNotice(`${created.name} को ग्राहक सूची में जोड़ा गया`);
      onRefresh();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'ग्राहक नहीं जुड़ सका');
    } finally {
      setAddingCustomer(false);
    }
  };

  const handleUdhaarConfirmed = ({
    kind,
    customerName,
    result,
  }: {
    kind: 'udhaar_received' | 'udhaar_given';
    customerName: string;
    result: RecordUdhaarReceivedResult;
  }) => {
    setActiveUdhaarAction(null);
    setSuccessNotice(
      kind === 'udhaar_received'
        ? `${customerName}: उधार जमा हुआ, नया बाकी ₹${result.new_balance}`
        : `${customerName}: उधार लिखा गया, नया बाकी ₹${result.new_balance}`,
    );
    onRefresh();
    if (selectedCustomerId) {
      void loadLedger(selectedCustomerId);
    }
  };

  if (selectedCustomer) {
    const reminderUrl = buildWhatsAppReminderUrl({
      customer: selectedCustomer,
      shop,
    });

    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => {
            setSelectedCustomerId(null);
            setActiveUdhaarAction(null);
          }}
          className="inline-flex min-h-11 items-center gap-2 rounded-2xl border-2 border-stone-200 bg-white px-4 py-2 text-sm font-extrabold text-stone-800 hover:bg-stone-100"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          सभी ग्राहक (All Customers)
        </button>

        {successNotice ? (
          <StatusBanner tone="success" title="खाता अपडेट हुआ" message={successNotice} />
        ) : null}

        <section className="rounded-3xl border-2 border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-stone-900">
                {selectedCustomer.name}
              </h2>
              <p className="text-sm font-medium text-stone-600">
                {selectedCustomer.phone || 'फ़ोन नंबर दर्ज नहीं'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-bold text-stone-500">पक्का बाकी</p>
              <p
                className={`text-2xl font-extrabold ${
                  selectedCustomer.balance > 0 ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                ₹{selectedCustomer.balance}
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <Button
              onClick={() => {
                setSuccessNotice(null);
                setActiveUdhaarAction('udhaar_received');
              }}
              icon={<HandCoins className="h-5 w-5" aria-hidden="true" />}
            >
              पैसे मिले
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setSuccessNotice(null);
                setActiveUdhaarAction('udhaar_given');
              }}
              icon={<Plus className="h-5 w-5" aria-hidden="true" />}
            >
              उधार दें
            </Button>
          </div>

          {reminderUrl ? (
            <div className="mt-3 space-y-2">
              <a
                href={reminderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-5 py-3 text-base font-extrabold text-white transition-colors hover:bg-emerald-800"
              >
                <MessageCircle className="h-5 w-5" aria-hidden="true" />
                WhatsApp रिमाइंडर भेजें (UPI लिंक सहित)
              </a>
              {!shop.upi_id && onOpenSettings ? (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="w-full text-center text-xs font-bold text-amber-800 underline"
                >
                  UPI भुगतान लिंक जोड़ने के लिए सेटिंग्स में UPI ID भरें
                </button>
              ) : null}
            </div>
          ) : (
            <p className="mt-3 text-center text-xs font-semibold text-stone-500">
              कोई पक्का बकाया नहीं — रिमाइंडर केवल पक्के बकाया (₹ &gt; 0) पर सक्रिय होता है।
            </p>
          )}
        </section>

        {activeUdhaarAction ? (
          <UdhaarConfirmCard
            shopId={shop.id}
            kind={activeUdhaarAction}
            spokenCustomerName={selectedCustomer.name}
            initialAmount={null}
            customers={customers}
            onConfirmed={handleUdhaarConfirmed}
            onCustomerCreated={() => onRefresh()}
            onCancel={() => setActiveUdhaarAction(null)}
          />
        ) : null}

        <section
          aria-label="Customer Ledger History"
          className="rounded-3xl border-2 border-stone-200 bg-white p-4"
        >
          <div className="mb-3 flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-teal-700" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-stone-900">
              लेन-देन इतिहास (Ledger History)
            </h3>
          </div>

          {ledgerError ? (
            <StatusBanner tone="error" title="इतिहास लोड नहीं हुआ" message={ledgerError} />
          ) : ledgerLoading ? (
            <p className="py-4 text-center text-sm font-bold text-stone-500">
              लोड हो रहा है...
            </p>
          ) : ledgerRows.length === 0 ? (
            <p className="py-4 text-center text-sm font-semibold text-stone-500">
              अभी कोई लेन-देन दर्ज नहीं है।
            </p>
          ) : (
            <ul className="space-y-2.5">
              {ledgerRows.map((entry) => {
                const isGiven = entry.type === 'udhaar_given';
                return (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5"
                  >
                    <div>
                      <p
                        className={`text-sm font-extrabold ${
                          isGiven ? 'text-red-700' : 'text-emerald-800'
                        }`}
                      >
                        {isGiven ? 'उधार दिया (+)' : 'उधार मिला (-)'}
                      </p>
                      <p className="text-xs font-medium text-stone-500">
                        {new Date(entry.created_at).toLocaleDateString('hi-IN')}
                        {entry.bill_id ? ' · बिल से' : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className={`text-base font-extrabold ${
                          isGiven ? 'text-red-700' : 'text-emerald-800'
                        }`}
                      >
                        {isGiven ? '+' : '-'}₹{entry.amount}
                      </p>
                      <p className="text-xs font-bold text-stone-600">
                        बाकी: ₹{entry.running_balance}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error || localError ? (
        <StatusBanner
          tone="error"
          title="त्रुटि"
          message={error ?? localError ?? ''}
        />
      ) : null}

      {successNotice ? (
        <StatusBanner tone="success" title="सफल" message={successNotice} />
      ) : null}

      <section className="rounded-3xl border-2 border-teal-200 bg-teal-50 p-4 text-center">
        <p className="text-xs font-extrabold uppercase tracking-wide text-teal-800">
          कुल उधार बकाया (Total Outstanding)
        </p>
        <p className="mt-1 text-3xl font-extrabold text-teal-950">
          ₹{totalOutstanding}
        </p>
      </section>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-stone-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ग्राहक खोजें (Search customer...)"
            aria-label="ग्राहक खोजें"
            className="min-h-12 w-full rounded-2xl border-2 border-stone-300 bg-white pr-4 pl-10 text-base text-stone-900 focus:border-teal-700 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-2xl bg-teal-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-teal-800"
        >
          <UserPlus className="h-5 w-5" aria-hidden="true" />
          नया ग्राहक
        </button>
      </div>

      {showAddForm ? (
        <form
          onSubmit={handleAddCustomer}
          className="space-y-3 rounded-3xl border-2 border-teal-300 bg-white p-4"
        >
          <input
            type="text"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="ग्राहक का नाम (उदा. सुरेश शर्मा)"
            aria-label="ग्राहक का नाम"
            className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2 text-base font-bold"
          />
          <input
            type="tel"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            placeholder="फ़ोन नंबर (वैकल्पिक)"
            aria-label="फ़ोन नंबर"
            className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2 text-base font-bold"
          />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => setShowAddForm(false)}>
              बंद करें
            </Button>
            <Button type="submit" loading={addingCustomer}>
              ग्राहक जोड़ें
            </Button>
          </div>
        </form>
      ) : null}

      {loading ? (
        <div className="rounded-3xl border-2 border-stone-200 bg-white p-6 text-center font-bold text-stone-600">
          ग्राहक लोड हो रहे हैं...
        </div>
      ) : filteredCustomers.length === 0 ? (
        <div className="rounded-3xl border-2 border-stone-200 bg-white p-6 text-center text-sm font-bold text-stone-600">
          कोई ग्राहक नहीं मिला।
        </div>
      ) : (
        <ul className="space-y-2.5" aria-label="Customer List">
          {filteredCustomers.map((customer) => {
            const reminderUrl = buildWhatsAppReminderUrl({ customer, shop });
            return (
              <li
                key={customer.id}
                className="flex items-center gap-2 rounded-3xl border-2 border-stone-200 bg-white p-3.5 shadow-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSuccessNotice(null);
                    setSelectedCustomerId(customer.id);
                  }}
                  className="flex min-h-13 min-w-0 flex-1 items-center justify-between text-left"
                >
                  <div className="min-w-0">
                    <p className="truncate text-lg font-extrabold text-stone-900">
                      {customer.name}
                    </p>
                    <p className="text-xs font-semibold text-stone-500">
                      {customer.phone || 'खाता देखने के लिए टैप करें →'}
                    </p>
                  </div>
                  <div className="shrink-0 pl-2 text-right">
                    <p
                      className={`text-xl font-extrabold ${
                        customer.balance > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      ₹{customer.balance}
                    </p>
                    <p className="text-xs font-bold text-stone-500">
                      {customer.balance > 0 ? 'बाकी' : 'साफ़'}
                    </p>
                  </div>
                </button>

                {reminderUrl ? (
                  <a
                    href={reminderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${customer.name} को WhatsApp रिमाइंडर`}
                    className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-700 text-white hover:bg-emerald-800"
                  >
                    <MessageCircle className="h-5 w-5" aria-hidden="true" />
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
