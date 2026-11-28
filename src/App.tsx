import { StatusBanner } from './components/StatusBanner';
import { AuthProvider } from './features/auth/AuthContext';
import { useAuth } from './features/auth/useAuth';
import { AuthScreen } from './features/auth/AuthScreen';
import { ShopSetupScreen } from './features/auth/ShopSetupScreen';
import { HomeShell } from './features/home/HomeShell';
import { useOnlineStatus } from './hooks/useOnlineStatus';

function AppContent() {
  const { user, shop, loading, error, configured } = useAuth();
  const isOnline = useOnlineStatus();

  if (!configured) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-8">
        <StatusBanner
          tone="warning"
          title="Supabase कॉन्फ़िगर नहीं है (Configuration Required)"
          message="कृपया .env में VITE_SUPABASE_URL और VITE_SUPABASE_ANON_KEY सेट करें।"
        />
      </main>
    );
  }

  if (loading) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-4">
        <div
          role="status"
          aria-label="Loading"
          className="h-12 w-12 animate-spin rounded-full border-4 border-teal-700 border-t-transparent"
        />
        <p className="text-lg font-bold text-stone-700">लोड हो रहा है...</p>
      </main>
    );
  }

  if (error && !user) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-8">
        <StatusBanner tone="error" title="कनेक्शन त्रुटि" message={error} />
      </main>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  if (!shop) {
    return <ShopSetupScreen />;
  }

  return <HomeShell isOnline={isOnline} />;
}

export function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;
