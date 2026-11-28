import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

let mockConfigured = true;
let mockSession: unknown = null;
const mockOnAuthStateChange = vi.fn(() => ({
  data: { subscription: { unsubscribe: vi.fn() } },
}));
const mockFetchOwnerShop = vi.fn();
const mockCreateOwnerShop = vi.fn();
const mockSignOutUser = vi.fn();
const mockListShopAudioCount = vi.fn();

const mockItemsData = vi.fn();
const mockCustomersData = vi.fn();
const mockBillsData = vi.fn();

vi.mock('./lib/supabase', () => ({
  VOICE_AUDIO_BUCKET: 'voice-audio',
  isSupabaseConfigured: () => mockConfigured,
  getSupabaseClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: mockSession }, error: null }),
      onAuthStateChange: mockOnAuthStateChange,
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => {
          if (table === 'items') {
            return { order: () => mockItemsData() };
          }
          if (table === 'customers') {
            return { order: () => mockCustomersData() };
          }
          if (table === 'bills') {
            return { gte: () => mockBillsData() };
          }
          if (table === 'staging_entries') {
            return {
              eq: () => ({
                eq: () => ({
                  order: async () => ({ data: [], error: null }),
                }),
              }),
            };
          }
          return Promise.resolve({ data: [], error: null });
        },
      }),
    }),
  }),
}));

vi.mock('./features/auth/authService', () => ({
  fetchOwnerShop: (...args: unknown[]) => mockFetchOwnerShop(...args),
  createOwnerShop: (...args: unknown[]) => mockCreateOwnerShop(...args),
  signOutUser: (...args: unknown[]) => mockSignOutUser(...args),
  listShopAudioCount: (...args: unknown[]) => mockListShopAudioCount(...args),
  signInWithEmail: vi.fn(),
  signUpWithEmail: vi.fn(),
  sendPhoneOtp: vi.fn(),
  verifyPhoneOtp: vi.fn(),
}));

describe('Phase 1-5 App Workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfigured = true;
    mockSession = null;
    mockItemsData.mockResolvedValue({ data: [], error: null });
    mockCustomersData.mockResolvedValue({ data: [], error: null });
    mockBillsData.mockResolvedValue({ data: [], error: null });
    mockListShopAudioCount.mockResolvedValue(0);
  });

  it('shows configuration warning when Supabase env variables are missing', () => {
    mockConfigured = false;
    render(<App />);
    expect(screen.getByText(/Supabase कॉन्फ़िगर नहीं है/i)).toBeInTheDocument();
  });

  it('shows AuthScreen when user is not signed in', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: /बोलो खाता/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^लॉगिन करें \(Sign In\)$/i })).toBeInTheDocument();
  });

  it('shows ShopSetupScreen when authenticated user has no shop and transitions to HomeShell on create', async () => {
    const user = userEvent.setup();
    mockSession = { user: { id: 'user-1', email: 'demo@bolokhata.in' } };
    mockFetchOwnerShop.mockResolvedValueOnce(null);
    mockCreateOwnerShop.mockResolvedValueOnce({
      id: 'shop-1',
      owner_id: 'user-1',
      name: 'Gupta Kirana',
      language: 'hi',
      upi_id: 'gupta@upi',
      created_at: '2026-11-26T00:00:00Z',
    });

    mockItemsData.mockResolvedValueOnce({
      data: [
        {
          id: 'item-1',
          shop_id: 'shop-1',
          name: 'Chawal',
          aliases: ['चावल'],
          unit: 'kg',
          cost_price: 40,
          selling_price: 48,
          stock: 50,
          low_stock_threshold: 10,
          created_at: '2026-11-26T00:00:00Z',
        },
        {
          id: 'item-2',
          shop_id: 'shop-1',
          name: 'Doodh',
          aliases: ['दूध'],
          unit: 'litre',
          cost_price: 52,
          selling_price: 60,
          stock: 4,
          low_stock_threshold: 5,
          created_at: '2026-11-26T00:00:00Z',
        },
      ],
      error: null,
    });
    mockCustomersData.mockResolvedValueOnce({
      data: [
        {
          id: 'c1',
          shop_id: 'shop-1',
          name: 'Ramesh Kumar',
          phone: null,
          balance: 100,
          created_at: '2026-11-26T00:00:00Z',
        },
        {
          id: 'c2',
          shop_id: 'shop-1',
          name: 'Ramesh Gupta',
          phone: null,
          balance: 0,
          created_at: '2026-11-26T00:00:00Z',
        },
        {
          id: 'c3',
          shop_id: 'shop-1',
          name: 'Sharma Ji',
          phone: null,
          balance: 50,
          created_at: '2026-11-26T00:00:00Z',
        },
        {
          id: 'c4',
          shop_id: 'shop-1',
          name: 'Meena Devi',
          phone: null,
          balance: 0,
          created_at: '2026-11-26T00:00:00Z',
        },
      ],
      error: null,
    });
    mockBillsData.mockResolvedValueOnce({
      data: [{ total: 240 }],
      error: null,
    });
    mockListShopAudioCount.mockResolvedValueOnce(3);

    render(<App />);

    expect(await screen.findByRole('heading', { name: /अपनी दुकान जोड़ें/i })).toBeInTheDocument();

    await user.type(screen.getByLabelText(/दुकान का नाम/i), 'Gupta Kirana');
    await user.type(screen.getByLabelText(/UPI ID/i), 'gupta@upi');
    await user.click(screen.getByRole('button', { name: /दुकान शुरू करें/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Gupta Kirana' })).toBeInTheDocument();
    });

    expect(await screen.findByText('₹240')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText(/कम स्टॉक अलर्ट: 1 सामान/i)).toBeInTheDocument();
  });
});
