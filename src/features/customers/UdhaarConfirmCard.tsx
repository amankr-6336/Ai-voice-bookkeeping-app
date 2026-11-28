import { useState, type FormEvent } from 'react';
import { Check, HandCoins, UserPlus, Volume2, X } from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import { speakHindi } from '../../lib/speech';
import type { Customer, RecordUdhaarReceivedResult } from '../../types/database';
import {
  buildUdhaarReadbackText,
  confirmUdhaarGiven,
  confirmUdhaarReceived,
  createShopCustomer,
  findMatchingCustomers,
} from './customerService';

interface UdhaarConfirmCardProps {
  shopId: string;
  kind: 'udhaar_received' | 'udhaar_given';
  spokenCustomerName: string | null;
  initialAmount: number | null;
  customers: Customer[];
  onConfirmed: (payload: {
    kind: 'udhaar_received' | 'udhaar_given';
    customerName: string;
    result: RecordUdhaarReceivedResult;
  }) => void;
  onCustomerCreated: (customer: Customer) => void;
  onCancel: () => void;
}

export function UdhaarConfirmCard({
  shopId,
  kind,
  spokenCustomerName,
  initialAmount,
  customers,
  onConfirmed,
  onCustomerCreated,
  onCancel,
}: UdhaarConfirmCardProps) {
  const matches = findMatchingCustomers(customers, spokenCustomerName);
  const ambiguous = matches.length > 1 ? matches : [];

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    matches.length === 1 ? matches[0].id : '',
  );
  const [amount, setAmount] = useState(
    initialAmount !== null ? String(initialAmount) : '',
  );
  const [newCustomerName, setNewCustomerName] = useState(
    matches.length === 0 && spokenCustomerName ? spokenCustomerName : '',
  );
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) ?? null;
  const parsedAmount = Number(amount);
  const projectedBalance =
    selectedCustomer && Number.isFinite(parsedAmount)
      ? kind === 'udhaar_received'
        ? Number((selectedCustomer.balance - parsedAmount).toFixed(2))
        : Number((selectedCustomer.balance + parsedAmount).toFixed(2))
      : null;

  const handleCreateCustomer = async () => {
    if (!newCustomerName.trim()) return;
    setError(null);
    setCreatingCustomer(true);
    try {
      const created = await createShopCustomer(shopId, newCustomerName);
      onCustomerCreated(created);
      setSelectedCustomerId(created.id);
      setNewCustomerName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ग्राहक नहीं जुड़ सका');
    } finally {
      setCreatingCustomer(false);
    }
  };

  const handleReadback = () => {
    speakHindi(
      buildUdhaarReadbackText({
        kind,
        customerName: selectedCustomer?.name ?? spokenCustomerName,
        amount: Number.isFinite(parsedAmount) ? parsedAmount : 0,
        ambiguousNames:
          !selectedCustomer && ambiguous.length > 1
            ? ambiguous.map((c) => c.name)
            : undefined,
      }),
    );
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedCustomerId) {
      setError('कृपया पहले ग्राहक चुनें (Please select a customer)');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const result =
        kind === 'udhaar_received'
          ? await confirmUdhaarReceived({
              shopId,
              customerId: selectedCustomerId,
              amount: parsedAmount,
              idempotencyKey,
            })
          : await confirmUdhaarGiven({
              shopId,
              customerId: selectedCustomerId,
              amount: parsedAmount,
              idempotencyKey,
            });

      const name = selectedCustomer?.name ?? 'ग्राहक';
      speakHindi(`${name} का नया बाकी ${result.new_balance} रुपये है।`);
      onConfirmed({ kind, customerName: name, result });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'लेन-देन सेव नहीं हुआ');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Confirm Udhaar Entry"
      className="rounded-3xl border-2 border-teal-500 bg-white p-5 shadow-md"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HandCoins className="h-6 w-6 text-teal-700" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-stone-900">
            {kind === 'udhaar_received'
              ? 'उधार जमा की पुष्टि (Udhaar Received)'
              : 'उधार देने की पुष्टि (Udhaar Given)'}
          </h2>
        </div>

        <button
          type="button"
          onClick={handleReadback}
          aria-label="हिंदी में सुनें (Read back)"
          className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-teal-50 px-3 py-1.5 text-xs font-extrabold text-teal-800 hover:bg-teal-100"
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          सुनें
        </button>
      </div>

      {ambiguous.length > 1 ? (
        <div className="mb-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5">
          <p className="text-sm font-extrabold text-amber-950">
            एक से ज़्यादा ग्राहक मिले — कृपया चुनें:
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {ambiguous.map((cust) => (
              <button
                key={cust.id}
                type="button"
                onClick={() => setSelectedCustomerId(cust.id)}
                className={`min-h-11 rounded-xl border-2 px-3.5 py-2 text-sm font-extrabold ${
                  selectedCustomerId === cust.id
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-amber-400 bg-white text-stone-900'
                }`}
              >
                {cust.name} (₹{cust.balance})
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="mb-3">
          <StatusBanner tone="error" title="त्रुटि" message={error} />
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label
            htmlFor="udhaar-customer"
            className="mb-1 block text-sm font-bold text-stone-700"
          >
            ग्राहक (Customer)
          </label>
          <select
            id="udhaar-customer"
            required
            value={selectedCustomerId}
            onChange={(e) => setSelectedCustomerId(e.target.value)}
            className="min-h-12 w-full rounded-2xl border-2 border-stone-300 bg-white px-3.5 py-2 text-base font-bold text-stone-900"
          >
            <option value="">-- ग्राहक चुनें --</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name} (बाकी ₹{customer.balance})
              </option>
            ))}
          </select>
        </div>

        {!selectedCustomer && (
          <div className="flex gap-2 rounded-2xl border border-stone-200 bg-stone-50 p-2.5">
            <input
              type="text"
              value={newCustomerName}
              onChange={(e) => setNewCustomerName(e.target.value)}
              placeholder="नया ग्राहक जोड़ें..."
              aria-label="नया ग्राहक जोड़ें"
              className="min-h-10 flex-1 rounded-xl border border-stone-300 bg-white px-3 text-sm font-bold text-stone-900"
            />
            <button
              type="button"
              disabled={creatingCustomer || !newCustomerName.trim()}
              onClick={() => void handleCreateCustomer()}
              className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-stone-800 px-3 text-xs font-extrabold text-white disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              जोड़ें
            </button>
          </div>
        )}

        <div>
          <label
            htmlFor="udhaar-amount"
            className="mb-1 block text-sm font-bold text-stone-700"
          >
            रकम ₹ (Amount)
          </label>
          <input
            id="udhaar-amount"
            type="number"
            step="any"
            min="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2 text-xl font-extrabold text-stone-900"
          />
        </div>

        {selectedCustomer && projectedBalance !== null ? (
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-stone-100 p-3 text-center">
            <div>
              <p className="text-xs font-bold text-stone-500">मौजूदा बाकी</p>
              <p className="text-lg font-extrabold text-stone-900">
                ₹{selectedCustomer.balance}
              </p>
            </div>
            <div>
              <p className="text-xs font-bold text-stone-500">नया बाकी</p>
              <p className="text-lg font-extrabold text-teal-800">
                ₹{projectedBalance}
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3 pt-1">
          <Button
            variant="outline"
            onClick={onCancel}
            disabled={submitting}
            icon={<X className="h-5 w-5" aria-hidden="true" />}
          >
            रद्द करें
          </Button>
          <Button
            type="submit"
            loading={submitting}
            icon={<Check className="h-5 w-5" aria-hidden="true" />}
          >
            पक्का करें
          </Button>
        </div>
      </form>
    </section>
  );
}
