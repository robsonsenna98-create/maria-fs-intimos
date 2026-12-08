import React, { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Eye, EyeOff, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

/**
 * Página pública /accept-invite — destino do link enviado pelo Supabase Auth
 * quando um membro da equipe é convidado. O Supabase JS detecta automaticamente o
 * hash com `access_token` / `refresh_token` e dispara `onAuthStateChange`
 * com event PASSWORD_RECOVERY (ou SIGNED_IN no fluxo de invite). A página
 * espera essa sessão e mostra o formulário "Definir sua senha".
 */
export const AcceptInvite: React.FC = () => {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error' | 'success'>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let alive = true;

    // 1) Tenta ler a sessão atual imediatamente (caso o hash já tenha sido
    //    consumido pelo Supabase JS antes do mount).
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      if (data.session?.user) {
        setUserEmail(data.session.user.email ?? null);
        setPhase('ready');
      }
    });

    // 2) onAuthStateChange dispara PASSWORD_RECOVERY/SIGNED_IN quando o hash
    //    do convite é trocado por sessão.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive) return;
      if (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        if (session?.user) {
          setUserEmail(session.user.email ?? null);
          setPhase('ready');
        }
      }
    });

    // 3) Fallback: se em 5s não conseguimos sessão e nem hash, mostramos erro.
    const fallback = window.setTimeout(() => {
      if (!alive) return;
      setPhase((p) => {
        if (p === 'loading') {
          setErrorMessage(
            'Link expirado ou inválido. Solicite um novo convite ao administrador da loja.',
          );
          return 'error';
        }
        return p;
      });
    }, 5000);

    return () => {
      alive = false;
      subscription.unsubscribe();
      window.clearTimeout(fallback);
    };
  }, []);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (password.length < 6) {
      toast.error('A senha deve ter ao menos 6 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      toast.error('As senhas não coincidem.');
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setPhase('success');
      toast.success('Bem-vindo! Sua senha foi definida.');
      window.setTimeout(() => navigate('/dashboard', { replace: true }), 1200);
    } catch (err) {
      console.error('[AcceptInvite] updateUser error', err);
      toast.error((err as Error).message || 'Não foi possível definir a senha.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex items-center justify-center px-4">
      <div className="max-w-md w-full bg-slate-900/70 border border-slate-800 rounded-2xl p-8 shadow-2xl">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl flex items-center justify-center border bg-slate-950">
          {phase === 'loading' && <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />}
          {phase === 'ready' && <Lock className="w-8 h-8 text-cyan-400" />}
          {phase === 'success' && <CheckCircle2 className="w-8 h-8 text-emerald-400" />}
          {phase === 'error' && <XCircle className="w-8 h-8 text-red-400" />}
        </div>

        <h1 className="text-xl font-semibold text-white text-center mb-2">
          {phase === 'loading' && 'Validando convite…'}
          {phase === 'ready' && 'Defina sua senha'}
          {phase === 'success' && 'Conta ativada'}
          {phase === 'error' && 'Convite inválido'}
        </h1>

        {phase === 'loading' && (
          <p className="text-sm text-slate-400 text-center">
            Aguarde, estamos confirmando seu link de convite.
          </p>
        )}

        {phase === 'error' && (
          <>
            <p className="text-sm text-slate-400 text-center mb-6">
              {errorMessage ?? 'Não foi possível validar o convite.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/auth', { replace: true })}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-700 bg-slate-900 text-slate-100 text-sm font-medium hover:bg-slate-800 transition-all"
            >
              Ir para a tela de login
            </button>
          </>
        )}

        {phase === 'success' && (
          <p className="text-sm text-slate-400 text-center">
            Redirecionando para o painel…
          </p>
        )}

        {phase === 'ready' && (
          <>
            {userEmail && (
              <p className="text-xs text-slate-500 text-center mb-6">
                Convite para <span className="font-mono text-slate-300">{userEmail}</span>
              </p>
            )}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="new-password"
                  className="text-xs font-medium text-slate-400 block"
                >
                  Definir sua senha
                </label>
                <div className="relative">
                  <input
                    id="new-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    minLength={6}
                    required
                    className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 pr-10 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                    aria-label={showPassword ? 'Esconder senha' : 'Mostrar senha'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">Mínimo 6 caracteres.</p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="confirm-password"
                  className="text-xs font-medium text-slate-400 block"
                >
                  Confirmar senha
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  minLength={6}
                  required
                  className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || password.length < 6 || password !== confirmPassword}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-gradient-to-r from-cyan-600 to-teal-600 text-white text-sm font-medium hover:from-cyan-500 hover:to-teal-500 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Definindo senha…
                  </>
                ) : (
                  'Ativar conta'
                )}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};

export default AcceptInvite;
