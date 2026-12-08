import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';
import ChatInterface from './components/ChatInterface';
import Contacts from './components/Contacts';
import Settings from './components/Settings';
import Team from './components/Team';
import Scheduling from './components/Scheduling';
import Kanban from './components/Kanban';
import Properties from './components/Properties';
import PublicProperty from './pages/PublicProperty';
import GoogleOAuthCallback from './pages/GoogleOAuthCallback';
import AcceptInvite from './pages/AcceptInvite';
import Auth from './pages/Auth';
import ProtectedRoute from './components/ProtectedRoute';

import { CompanySettingsProvider } from './hooks/useCompanySettings';
import { AuthProvider } from './hooks/useAuth';
import { Toaster } from 'sonner';
import { OnboardingWizard } from './components/OnboardingWizard';
import { useOnboardingStatus } from './hooks/useOnboardingStatus';

// Chave em sessionStorage: persiste através de remounts do AppLayout (que
// ocorrem quando o ProtectedRoute alterna entre spinner e children durante
// refresh de token do Supabase), mas é resetada em nova aba ou refresh do
// browser — exatamente o comportamento desejado: usuário continua vendo o
// wizard automaticamente em sessões novas até completar o onboarding.
const SESSION_DISMISSED_KEY = 'onboarding_wizard_dismissed_session';

const wasDismissedThisSession = (): boolean => {
  try {
    return sessionStorage.getItem(SESSION_DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
};

/**
 * Intercepta tokens de auth do Supabase no hash da URL.
 *
 * Quando o usuário clica em um link de convite/recovery enviado pelo Supabase
 * Auth, ele aterrissa na Site URL configurada no projeto (atualmente "/").
 * O hash contém `#access_token=...&type=invite` (ou `type=recovery`). Sem
 * interceptação, o ProtectedRoute redireciona o usuário para /auth ou
 * /dashboard antes do Supabase JS conseguir consumir o hash, e a página
 * /accept-invite nunca é atingida.
 *
 * Este componente, montado dentro do BrowserRouter, detecta o hash de auth
 * e navega para /accept-invite preservando o hash inteiro — só então o
 * AcceptInvite consegue escutar onAuthStateChange e mostrar o form de senha.
 */
function AuthHashRedirect() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const hash = window.location.hash;
    if (
      hash &&
      (hash.includes('access_token') ||
        hash.includes('type=invite') ||
        hash.includes('type=recovery')) &&
      location.pathname !== '/accept-invite'
    ) {
      navigate('/accept-invite' + hash, { replace: true });
    }
  }, [location.pathname, navigate]);

  return null;
}

// Componente de Layout que envolve a aplicação principal
const AppLayout: React.FC = () => {
  const [showOnboarding, setShowOnboarding] = useState(false);
  const { isComplete, hasSeenWizard, loading } = useOnboardingStatus();

  useEffect(() => {
    if (!loading && !isComplete && !hasSeenWizard && !wasDismissedThisSession()) {
      setShowOnboarding(true);
    }
  }, [loading, isComplete, hasSeenWizard]);

  return (
    <div className="flex h-screen w-full bg-background text-foreground overflow-hidden">
      {/* Background Ambient Glows */}
      <div className="fixed top-0 left-0 w-[500px] h-[500px] bg-primary/20 rounded-full blur-[128px] pointer-events-none -translate-x-1/2 -translate-y-1/2 z-0"></div>
      <div className="fixed bottom-0 right-0 w-[500px] h-[500px] bg-accent/10 rounded-full blur-[128px] pointer-events-none translate-x-1/2 translate-y-1/2 z-0"></div>
      
      <Sidebar />
      
      <main className="flex-1 h-full overflow-hidden relative z-10 flex flex-col">
        {/* Top Border Gradient */}
        <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-border to-transparent opacity-50 z-20"></div>
        
        <div className="flex-1 w-full h-full relative">
          <Outlet context={{ showOnboarding, setShowOnboarding }} />
        </div>
      </main>

      <OnboardingWizard
        isOpen={showOnboarding}
        onClose={() => {
          try {
            sessionStorage.setItem(SESSION_DISMISSED_KEY, 'true');
          } catch {
            // sessionStorage indisponível (private mode etc.): ignora — o
            // wizard apenas voltará a abrir no próximo refetch, mas o
            // usuário pode fechar de novo.
          }
          setShowOnboarding(false);
        }}
      />
    </div>
  );
};

const App: React.FC = () => {
  return (
    <AuthProvider>
      <CompanySettingsProvider>
        <BrowserRouter>
          <AuthHashRedirect />
          <Routes>
            {/* Public Routes */}
            <Route path="/auth" element={<Auth />} />
            <Route path="/p/:code" element={<PublicProperty />} />
            <Route path="/oauth/google/callback" element={<GoogleOAuthCallback />} />
            <Route path="/accept-invite" element={<AcceptInvite />} />

            {/* Protected Routes (With Sidebar) */}
            <Route element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/pipeline" element={<Kanban />} />
              <Route path="/chat" element={<ChatInterface />} />
              <Route path="/contacts" element={<Contacts />} />
              <Route path="/imoveis" element={<Properties />} />
              <Route path="/scheduling" element={<Scheduling />} />
              <Route path="/team" element={<Team />} />
              <Route path="/settings" element={<Settings />} />
            </Route>
            
            {/* Catch all - redirect to dashboard */}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster 
          position="top-right"
          richColors
          theme="dark"
        />
      </CompanySettingsProvider>
    </AuthProvider>
  );
};

export default App;
