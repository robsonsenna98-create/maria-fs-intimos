import React, { useEffect, useState } from 'react';
import { Home, MapPin, ExternalLink } from 'lucide-react';
import { api } from '../services/api';
import type { PropertyInterest } from '../types';

interface Props {
  contactId: string | null | undefined;
  className?: string;
}

const LEVEL_LABEL: Record<string, string> = { high: 'Alto', medium: 'Médio', low: 'Baixo' };
const LEVEL_STYLES: Record<string, string> = {
  high: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  medium: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20',
  low: 'bg-slate-700/40 text-slate-300 border-slate-700',
};

function brl(v: number | null | undefined): string {
  if (v == null) return '—';
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
}

/**
 * Bloco de imóveis recomendados pela Maria, renderizado no drawer CRM do
 * ChatInterface (à direita do thread de mensagens).
 */
export const PropertyInterestsBlock: React.FC<Props> = ({ contactId, className }) => {
  const [items, setItems] = useState<PropertyInterest[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!contactId) {
      setItems([]);
      return;
    }
    let alive = true;
    setLoading(true);
    api
      .fetchPropertyInterests(contactId)
      .then((data) => {
        if (alive) setItems(data);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [contactId]);

  if (!contactId) return null;
  if (!loading && items.length === 0) return null;

  return (
    <div className={`space-y-3 ${className ?? ''}`}>
      <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
        <Home className="w-4 h-4" />
        Imóveis recomendados
      </h4>
      {loading ? (
        <p className="text-xs text-slate-500">Carregando…</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((i) => {
            const p = i.property;
            const cover =
              p?.photos?.[0] ??
              `https://ui-avatars.com/api/?name=${encodeURIComponent(p?.code ?? 'IM')}&background=0f172a&color=22d3ee&size=120`;
            const price =
              p?.transaction === 'aluguel'
                ? `${brl(p?.price_rent)}/mês`
                : brl(p?.price_sale ?? p?.price_rent);
            return (
              <li
                key={i.id}
                className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-800/50 border border-slate-700/50"
              >
                <img src={cover} alt="" className="w-12 h-12 rounded-md object-cover bg-slate-900" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                    <span>{p?.code ?? '—'}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md border text-[9px] ${LEVEL_STYLES[i.interest_level] ?? LEVEL_STYLES.medium}`}
                    >
                      {LEVEL_LABEL[i.interest_level] ?? i.interest_level}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-white truncate">{p?.title ?? 'Imóvel'}</p>
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <MapPin className="w-3 h-3" />
                    <span className="truncate">{p?.neighborhood ?? '—'}</span>
                    <span>·</span>
                    <span className="text-cyan-400 font-medium">{price}</span>
                  </div>
                </div>
                {p?.id && (
                  <a
                    href={`/imoveis?focus=${p.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-md text-slate-400 hover:text-cyan-400 hover:bg-slate-900"
                    title="Abrir no catálogo"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
