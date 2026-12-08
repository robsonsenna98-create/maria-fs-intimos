import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, XCircle, Loader2, ArrowRight } from 'lucide-react';

/**
 * Página pública que recebe o redirect do Google OAuth depois que o usuário
 * autoriza o app. A Edge Function google-oauth-callback faz a troca do
 * authorization code por refresh_token e redireciona aqui com query params:
 *
 *   /oauth/google/callback?status=success&email=<google_email>
 *   /oauth/google/callback?status=error&message=<motivo>
 *
 * Mostra feedback visual e redireciona para /team em 5 segundos.
 */
export const GoogleOAuthCallback: React.FC = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const status = params.get('status');
  const email = params.get('email');
  const message = params.get('message');

  const [remaining, setRemaining] = useState(5);

  const isSuccess = status === 'success';
  const isError = status === 'error';
  const isPending = !isSuccess && !isError;

  useEffect(() => {
    if (isPending) return;
    const tick = window.setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          window.clearInterval(tick);
          navigate('/team', { replace: true });
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => window.clearInterval(tick);
  }, [isPending, navigate]);

  const headline = useMemo(() => {
    if (isSuccess) return 'Google Calendar conectado';
    if (isError) return 'Erro ao conectar';
    return 'Processando conexão…';
  }, [isSuccess, isError]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex items-center justify-center px-4">
      <div className="max-w-md w-full bg-slate-900/70 border border-slate-800 rounded-2xl p-8 text-center shadow-2xl">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl flex items-center justify-center border bg-slate-950">
          {isSuccess && <CheckCircle2 className="w-8 h-8 text-emerald-400" />}
          {isError && <XCircle className="w-8 h-8 text-red-400" />}
          {isPending && <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />}
        </div>

        <h1 className="text-xl font-semibold text-white mb-2">{headline}</h1>

        {isSuccess && (
          <p className="text-sm text-slate-300">
            Conectado como{' '}
            <span className="font-mono text-emerald-300">{email ?? 'conta Google'}</span>. A Maria
            já pode criar follow-ups diretamente na sua agenda.
          </p>
        )}
        {isError && (
          <p className="text-sm text-slate-400">
            {message ?? 'Não foi possível concluir a autorização. Tente novamente em alguns instantes.'}
          </p>
        )}
        {isPending && (
          <p className="text-sm text-slate-400">
            Aguardando confirmação do Google. Não feche esta janela.
          </p>
        )}

        {!isPending && (
          <div className="mt-6 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/team', { replace: true })}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-teal-600 text-white text-sm font-medium hover:from-cyan-500 hover:to-teal-500 transition-all"
            >
              Voltar para a equipe
              <ArrowRight className="w-4 h-4" />
            </button>
            <span className="text-xs text-slate-500">
              Redirecionando automaticamente em {remaining}s
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default GoogleOAuthCallback;
