import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthScreen } from './AuthScreen';

const mockSignInWithEmail = vi.fn();
const mockSignUpWithEmail = vi.fn();
const mockSendPhoneOtp = vi.fn();
const mockVerifyPhoneOtp = vi.fn();

vi.mock('./authService', () => ({
  signInWithEmail: (...args: unknown[]) => mockSignInWithEmail(...args),
  signUpWithEmail: (...args: unknown[]) => mockSignUpWithEmail(...args),
  sendPhoneOtp: (...args: unknown[]) => mockSendPhoneOtp(...args),
  verifyPhoneOtp: (...args: unknown[]) => mockVerifyPhoneOtp(...args),
}));

describe('AuthScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('submits email sign-in and surfaces errors cleanly', async () => {
    const user = userEvent.setup();
    mockSignInWithEmail.mockRejectedValueOnce(new Error('Invalid login credentials'));

    render(<AuthScreen />);

    await user.type(screen.getByLabelText(/ईमेल/i), 'demo@bolokhata.in');
    await user.type(screen.getByLabelText(/पासवर्ड/i), 'DemoUser123!');
    await user.click(screen.getByRole('button', { name: /^लॉगिन करें \(Sign In\)$/i }));

    expect(mockSignInWithEmail).toHaveBeenCalledWith('demo@bolokhata.in', 'DemoUser123!');
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid login credentials');
  });

  it('switches to Phone OTP mode and verifies OTP', async () => {
    const user = userEvent.setup();
    mockSendPhoneOtp.mockResolvedValueOnce({});
    mockVerifyPhoneOtp.mockResolvedValueOnce({});

    render(<AuthScreen />);

    await user.click(screen.getByRole('tab', { name: /फ़ोन/i }));
    await user.type(screen.getByLabelText(/मोबाइल नंबर/i), '9876543210');
    await user.click(screen.getByRole('button', { name: /OTP भेजें/i }));

    await waitFor(() => {
      expect(mockSendPhoneOtp).toHaveBeenCalledWith('9876543210');
    });

    await user.type(screen.getByLabelText(/OTP कोड/i), '123456');
    await user.click(screen.getByRole('button', { name: /OTP से लॉगिन करें/i }));

    await waitFor(() => {
      expect(mockVerifyPhoneOtp).toHaveBeenCalledWith('9876543210', '123456');
    });
  });

  it('triggers 1-tap Demo Login using seeded demo credentials', async () => {
    const user = userEvent.setup();
    mockSignInWithEmail.mockResolvedValueOnce({});

    render(<AuthScreen />);
    await user.click(screen.getByRole('button', { name: /डेमो दुकान से लॉगिन करें/i }));

    await waitFor(() => {
      expect(mockSignInWithEmail).toHaveBeenCalledWith(
        'demo@bolokhata.in',
        'DemoUser123!',
      );
    });
  });
});
