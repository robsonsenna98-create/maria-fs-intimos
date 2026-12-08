import React, { useEffect, useState } from 'react';
import { Building2, Search } from 'lucide-react';
import { api } from '../services/api';
import type { Property } from '../types';

interface Props {
  value: string | null;
  onChange: (id: string | null, property?: Property | null) => void;
  className?: string;
  placeholder?: string;
}

/**
 * Combobox simples para escolher um imóvel. Lista os primeiros 30 imóveis
 * e filtra client-side por código, título ou bairro. Usado no formulário
 * de agendamento quando type=visitacao.
 */
export const PropertyPicker: React.FC<Props> = ({ value, onChange, className, placeholder }) => {
  const [items, setItems] = useState<Property[]>([]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api
      .fetchProperties({})
      .then((data) => alive && setItems(data.slice(0, 200)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const selected = value ? items.find((i) => i.id === value) ?? null : null;
  const term = search.toLowerCase();
  const filtered = term
    ? items.filter(
        (p) =>
          (p.code ?? '').toLowerCase().includes(term) ||
          (p.title ?? '').toLowerCase().includes(term) ||
          (p.neighborhood ?? '').toLowerCase().includes(term),
      )
    : items;

  return (
    <div className={`relative ${className ?? ''}`}>
      {selected && !open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="w-full text-left bg-slate-950 border border-slate-800 rounded-lg p-3 flex items-center gap-3 hover:border-cyan-500/50 transition-colors"
        >
          <div className="w-10 h-10 rounded-md bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500 overflow-hidden">
            {selected.photos[0] ? (
              <img src={selected.photos[0]} alt="" className="w-full h-full object-cover" />
            ) : (
              <Building2 className="w-4 h-4" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
              {selected.code ?? '—'}
            </div>
            <div className="text-sm text-white font-medium truncate">{selected.title ?? 'Imóvel'}</div>
            <div className="text-xs text-slate-400 truncate">{selected.neighborhood ?? '—'}</div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange(null);
            }}
            className="text-xs text-slate-500 hover:text-red-400 font-medium px-2"
          >
            Limpar
          </button>
        </button>
      ) : (
        <>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onFocus={() => setOpen(true)}
              onChange={(e) => {
                setSearch(e.target.value);
                setOpen(true);
              }}
              placeholder={placeholder ?? 'Buscar por código, título ou bairro'}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-10 pr-3 py-2.5 text-sm text-white focus:ring-1 focus:ring-cyan-500 outline-none placeholder:text-slate-600"
            />
          </div>
          {open && (
            <div className="absolute z-30 mt-1 left-0 right-0 max-h-72 overflow-y-auto bg-slate-950 border border-slate-800 rounded-lg shadow-xl">
              {loading ? (
                <div className="p-3 text-xs text-slate-500">Carregando…</div>
              ) : filtered.length === 0 ? (
                <div className="p-3 text-xs text-slate-500">Nenhum imóvel encontrado.</div>
              ) : (
                <ul>
                  {filtered.slice(0, 25).map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onChange(p.id, p);
                          setOpen(false);
                          setSearch('');
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-slate-900 flex items-center gap-3"
                      >
                        <div className="w-8 h-8 rounded-md bg-slate-900 border border-slate-800 flex items-center justify-center overflow-hidden text-slate-500">
                          {p.photos[0] ? (
                            <img src={p.photos[0]} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Building2 className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                            {p.code ?? '—'}
                          </div>
                          <div className="text-sm text-white truncate">{p.title ?? 'Imóvel'}</div>
                          <div className="text-xs text-slate-400 truncate">{p.neighborhood ?? '—'}</div>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
                className="w-full text-center text-xs text-slate-500 hover:text-slate-300 py-2 border-t border-slate-800"
              >
                Sem imóvel vinculado
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
