import React, { useState, useEffect, useRef, useCallback } from 'react';
import { QrCode, Loader2, CheckCircle, RefreshCw, Smartphone, Key, Link2, AlertTriangle, Unplug } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/Button';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface EvolutionConnectProps {
  evolutionApiUrl: string;
  onEvolutionApiUrlChange: (value: string) => void;
  connectionType: string | null;
  whatsappConnected: boolean;
  whatsappPhoneNumber: string | null;
  onStatusChange?: () => void;
}

type ViewStatus = 'unknown' | 'qr_required' | 'connected' | 'disconnected';

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1, delayChildren: 0.1 },
  },
} as const;

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { type: "spring" as const, stiffness: 300, damping: 24 }
  },
};

// Tela "Conectar WhatsApp" por QR Code via Evolution API (instância única
// "fs-intimos", servidor Evolution da Ana). A chave digitada aqui é usada
// só para testar e criar a instância — ela NÃO é salva no banco. Para a
// Maria enviar e receber mensagens, a mesma chave precisa estar salva como
// segredo EVOLUTION_API_KEY no Supabase (Edge Functions → Secrets).
export const EvolutionConnect: React.FC<EvolutionConnectProps> = ({
  evolutionApiUrl,
  onEvolutionApiUrlChange,
  connectionType,
  whatsappConnected,
  whatsappPhoneNumber,
  onStatusChange,
}) => {
  const [apiKey, setApiKey] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isFetchingQr, setIsFetchingQr] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [viewStatus, setViewStatus] = useState<ViewStatus>(
    connectionType === 'qr' && whatsappConnected ? 'connected' : 'unknown',
  );
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const fetchQr = useCallback(async () => {
    setIsFetchingQr(true);
    try {
      const { data, error } = await supabase.functions.invoke('get-evolution-qrcode', { body: {} });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (data?.connected) {
        setQrCode(null);
        setViewStatus('connected');
        stopPolling();
        onStatusChange?.();
      } else if (data?.qr_code) {
        setQrCode(data.qr_code);
        setViewStatus('qr_required');
      } else {
        setViewStatus('disconnected');
      }
    } catch (err) {
      console.warn('[EvolutionConnect] QR fetch error:', err);
    } finally {
      setIsFetchingQr(false);
    }
  }, [stopPolling, onStatusChange]);

  const startPolling = useCallback(() => {
    stopPolling();
    pollingRef.current = setInterval(() => fetchQr(), 5000);
  }, [fetchQr, stopPolling]);

  // Ao abrir com QR já configurado, buscar o status atual
  useEffect(() => {
    if (connectionType === 'qr') {
      if (whatsappConnected) {
        setViewStatus('connected');
      } else {
        fetchQr();
        startPolling();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTest = async () => {
    if (!evolutionApiUrl.trim() || !apiKey.trim()) {
      toast.error('Preencha a URL da Evolution API e a chave antes de testar.');
      return;
    }
    setIsTesting(true);
    setTestResult(null);
    try {
      const { data, error } = await supabase.functions.invoke('test-evolution-connection', {
        body: { api_url: evolutionApiUrl.trim(), api_key: apiKey.trim() },
      });
      if (error) throw error;
      if (data?.success) {
        setTestResult({ ok: true, message: data.message || 'Evolution API acessível e credenciais válidas!' });
      } else {
        setTestResult({ ok: false, message: data?.error || 'Falha ao conectar na Evolution API.' });
      }
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : 'Erro ao testar conexão.' });
    } finally {
      setIsTesting(false);
    }
  };

  const handleCreateInstance = async () => {
    if (!evolutionApiUrl.trim() || !apiKey.trim()) {
      toast.error('Preencha a URL da Evolution API e a chave antes de criar a instância.');
      return;
    }
    setIsCreating(true);
    try {
      const { data, error } = await supabase.functions.invoke('create-evolution-instance', {
        body: { api_url: evolutionApiUrl.trim(), api_key: apiKey.trim() },
      });
      if (error) throw error;
      if (!data?.success) {
        throw new Error(data?.error || 'Erro ao criar instância');
      }
      onStatusChange?.();
      if (data.qr_code) {
        setQrCode(data.qr_code);
        setViewStatus('qr_required');
        startPolling();
      } else if (data.status === 'connected') {
        setViewStatus('connected');
      } else {
        setViewStatus('qr_required');
        await fetchQr();
        startPolling();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido';
      toast.error(msg);
    } finally {
      setIsCreating(false);
    }
  };

  const handleDisconnect = async () => {
    setIsDisconnecting(true);
    try {
      const { data, error } = await supabase.functions.invoke('delete-evolution-instance', { body: {} });
      if (error) throw error;
      if (!data?.success) {
        throw new Error(data?.error || 'Erro ao desconectar');
      }
      stopPolling();
      setQrCode(null);
      setViewStatus('disconnected');
      onStatusChange?.();
      toast.success('WhatsApp desconectado.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao desconectar.');
    } finally {
      setIsDisconnecting(false);
    }
  };

  const isConnected = viewStatus === 'connected' || (connectionType === 'qr' && whatsappConnected && viewStatus !== 'qr_required');

  return (
    <motion.div
      className="space-y-8"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      <motion.div variants={itemVariants} className="text-center mb-8">
        <motion.div
          className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-green-500/20 border border-emerald-500/30 flex items-center justify-center"
          whileHover={{ scale: 1.05, rotate: 5 }}
          transition={{ type: "spring", stiffness: 400 }}
        >
          <QrCode className="w-8 h-8 text-emerald-400" />
        </motion.div>
        <h3 className="text-xl font-semibold text-foreground mb-2">Conectar WhatsApp por QR Code</h3>
        <p className="text-muted-foreground text-sm max-w-md mx-auto">
          Conecte o número da loja <strong className="text-foreground">(28) 99252-9679</strong> escaneando
          o QR Code com o WhatsApp do celular. Usa o servidor Evolution API da Ana.
        </p>
      </motion.div>

      <div className="space-y-6 max-w-md mx-auto">
        <motion.div variants={itemVariants} className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 flex gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-200/90">
            O QR Code usa a Evolution API, que não é a API oficial do WhatsApp — há risco
            de banimento do número. Sem a URL e a chave da Evolution, o QR não é gerado.
          </p>
        </motion.div>

        <motion.div variants={itemVariants} className="space-y-2">
          <Label htmlFor="evolutionApiUrl" className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-muted-foreground" />
            URL da Evolution API
          </Label>
          <Input
            id="evolutionApiUrl"
            value={evolutionApiUrl}
            onChange={(e) => onEvolutionApiUrlChange(e.target.value)}
            placeholder="https://sua-evolution.dominio.com"
            className="font-mono text-sm focus:ring-emerald-500"
          />
        </motion.div>

        <motion.div variants={itemVariants} className="space-y-2">
          <Label htmlFor="evolutionApiKey" className="flex items-center gap-2">
            <Key className="w-4 h-4 text-muted-foreground" />
            Chave da Evolution API
          </Label>
          <Input
            id="evolutionApiKey"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Chave global (AUTHENTICATION_API_KEY)"
            className="font-mono text-sm focus:ring-emerald-500"
          />
          <p className="text-xs text-muted-foreground">
            A chave digitada aqui é usada só para testar e criar a instância — ela não é
            salva no banco. Para a Maria enviar e receber mensagens, salve a mesma chave
            como segredo <code className="font-mono text-foreground">EVOLUTION_API_KEY</code> no
            Supabase (Edge Functions → Secrets).
          </p>
        </motion.div>

        <motion.div variants={itemVariants}>
          <Button
            variant="outline"
            onClick={handleTest}
            disabled={isTesting || !evolutionApiUrl.trim() || !apiKey.trim()}
            className="w-full gap-2"
          >
            {isTesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
            Testar conexão
          </Button>
          {testResult && (
            <p className={`text-xs mt-2 text-center ${testResult.ok ? 'text-emerald-400' : 'text-red-400'}`}>
              {testResult.message}
            </p>
          )}
        </motion.div>

        <AnimatePresence mode="wait">
          {isConnected ? (
            <motion.div
              key="connected"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center py-6 gap-4"
            >
              <div className="w-20 h-20 rounded-full bg-emerald-500/10 flex items-center justify-center border-2 border-emerald-500/20">
                <CheckCircle className="w-10 h-10 text-emerald-400" />
              </div>
              <div className="text-center">
                <p className="font-semibold text-foreground text-lg">WhatsApp Conectado!</p>
                <p className="text-sm text-muted-foreground mt-1">
                  {whatsappPhoneNumber
                    ? <>Número conectado: <strong className="text-foreground">{whatsappPhoneNumber}</strong></>
                    : 'Instância fs-intimos ativa e pronta.'}
                </p>
              </div>
              <Button
                variant="outline"
                onClick={handleDisconnect}
                disabled={isDisconnecting}
                className="gap-2"
              >
                {isDisconnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unplug className="w-4 h-4" />}
                Desconectar
              </Button>
            </motion.div>
          ) : viewStatus === 'qr_required' ? (
            <motion.div
              key="qrcode"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center gap-4 py-2"
            >
              <div className="text-center">
                <p className="font-medium text-foreground">Escaneie o QR Code</p>
                <p className="text-sm text-muted-foreground">WhatsApp → Menu → Aparelhos Conectados → Conectar</p>
              </div>
              <div className="w-56 h-56 rounded-xl border-2 border-primary/20 bg-card flex items-center justify-center overflow-hidden">
                {isFetchingQr && !qrCode ? (
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <Loader2 className="w-8 h-8 animate-spin" />
                    <span className="text-xs">Gerando QR...</span>
                  </div>
                ) : qrCode ? (
                  <img
                    src={qrCode.startsWith('data:') ? qrCode : `data:image/png;base64,${qrCode}`}
                    alt="QR Code WhatsApp"
                    className="w-full h-full object-contain p-2"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <QrCode className="w-10 h-10" />
                    <span className="text-xs">QR não disponível</span>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <RefreshCw className="w-3 h-3 animate-spin" />
                Aguardando conexão automaticamente...
              </div>
              <Button
                variant="outline"
                className="gap-2"
                onClick={() => fetchQr()}
                disabled={isFetchingQr}
              >
                <RefreshCw className={`w-4 h-4 ${isFetchingQr ? 'animate-spin' : ''}`} />
                Atualizar QR
              </Button>
            </motion.div>
          ) : (
            <motion.div
              key="create"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pt-2"
            >
              <Button
                onClick={handleCreateInstance}
                disabled={isCreating || !evolutionApiUrl.trim() || !apiKey.trim()}
                className="w-full gap-2"
              >
                {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Smartphone className="w-4 h-4" />}
                {isCreating ? 'Criando instância...' : 'Gerar instância e QR Code'}
              </Button>
              <p className="text-xs text-muted-foreground text-center mt-2">
                Cria a instância <code className="font-mono">fs-intimos</code> no servidor Evolution
                e configura o recebimento de mensagens automaticamente.
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
};
