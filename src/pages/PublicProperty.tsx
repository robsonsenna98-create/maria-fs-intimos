import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Bed,
  Bath,
  Car,
  Ruler,
  Home,
  MapPin,
  Calendar,
  DollarSign,
  Loader2,
  ImageOff,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import type { Property, PropertyStatus, PropertyTransaction, PropertyType } from '../types';

// Número de WhatsApp da imobiliária para o CTA público. Configurável via env
// (VITE_PUBLIC_WHATSAPP). Aceita formato com ou sem '+' e sem máscara.
const DEFAULT_WHATSAPP = '5548916085533';
const WHATSAPP_NUMBER = ((import.meta.env.VITE_PUBLIC_WHATSAPP as string | undefined) ?? DEFAULT_WHATSAPP).replace(/\D/g, '');

const TYPE_LABEL: Record<PropertyType, string> = {
  apartamento: 'Apartamento',
  casa: 'Casa',
  cobertura: 'Cobertura',
  loft: 'Loft',
  sobrado: 'Sobrado',
  comercial: 'Comercial',
  lote: 'Lote',
  galpao: 'Galpão',
};

const TRANSACTION_LABEL: Record<PropertyTransaction, string> = {
  venda: 'Venda',
  aluguel: 'Aluguel',
  venda_aluguel: 'Venda e aluguel',
  permuta: 'Permuta',
};

const STATUS_LABEL: Record<PropertyStatus, string> = {
  disponivel: 'Disponível',
  reservado: 'Reservado',
  vendido: 'Vendido',
  alugado: 'Alugado',
  indisponivel: 'Indisponível',
};

const STATUS_STYLES: Record<PropertyStatus, string> = {
  disponivel: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  reservado: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  vendido: 'bg-slate-700/40 text-slate-300 border-slate-700',
  alugado: 'bg-slate-700/40 text-slate-300 border-slate-700',
  indisponivel: 'bg-slate-800 text-slate-500 border-slate-700',
};

function humanizeFeature(raw: string): string {
  return raw
    .split('_')
    .map((part, i) =>
      i === 0 && part.length ? part[0].toUpperCase() + part.slice(1) : part,
    )
    .join(' ');
}

function brl(value: number | null | undefined): string {
  if (value == null) return '—';
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });
}

function normalizeProperty(row: any): Property {
  return {
    id: row.id,
    code: row.code ?? null,
    title: row.title ?? null,
    type: row.type ?? null,
    transaction: row.transaction ?? null,
    status: row.status ?? 'disponivel',
    price_sale: row.price_sale ?? null,
    price_rent: row.price_rent ?? null,
    address: row.address ?? null,
    neighborhood: row.neighborhood ?? null,
    city: row.city ?? null,
    state: row.state ?? null,
    zipcode: row.zipcode ?? null,
    area_total: row.area_total ?? null,
    area_util: row.area_util ?? null,
    bedrooms: row.bedrooms ?? 0,
    suites: row.suites ?? 0,
    bathrooms: row.bathrooms ?? 0,
    parking_spots: row.parking_spots ?? 0,
    condominium_fee: row.condominium_fee ?? null,
    iptu_annual: row.iptu_annual ?? null,
    year_built: row.year_built ?? null,
    features: Array.isArray(row.features) ? row.features : [],
    photos: Array.isArray(row.photos) ? row.photos : [],
    description: row.description ?? null,
    is_featured: !!row.is_featured,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export const PublicProperty: React.FC = () => {
  const { code } = useParams<{ code: string }>();
  const [property, setProperty] = useState<Property | null>(null);
  const [loading, setLoading] = useState(true);
  const [activePhoto, setActivePhoto] = useState(0);

  useEffect(() => {
    if (!code) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setProperty(null);
    setActivePhoto(0);

    const lookupCode = decodeURIComponent(code);
    (supabase as any)
      .from('properties')
      .select('*')
      .eq('code', lookupCode)
      .eq('status', 'disponivel')
      .maybeSingle()
      .then(({ data }: { data: unknown }) => {
        if (!alive) return;
        setProperty(data ? normalizeProperty(data) : null);
      })
      .catch(() => {
        if (alive) setProperty(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [code]);

  const whatsappLink = useMemo(() => {
    const codeText = property?.code ?? code ?? '';
    const message =
      property
        ? `Olá, tenho interesse no imóvel ${codeText}${property.title ? ` (${property.title})` : ''}. Pode me passar mais informações?`
        : 'Olá, gostaria de saber mais sobre um imóvel.';
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  }, [property, code]);

  const visitLink = useMemo(() => {
    const codeText = property?.code ?? code ?? '';
    const message = property
      ? `Olá, gostaria de agendar uma visita ao imóvel ${codeText}${property.title ? ` (${property.title})` : ''}.`
      : 'Olá, gostaria de agendar uma visita.';
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  }, [property, code]);

  if (loading) {
    return (
      <PageShell>
        <div className="flex items-center justify-center py-32">
          <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
        </div>
      </PageShell>
    );
  }

  if (!property) {
    return (
      <PageShell>
        <div className="max-w-xl mx-auto mt-20 p-8 rounded-2xl border border-slate-800 bg-slate-900/50 text-center">
          <ImageOff className="w-10 h-10 text-slate-500 mx-auto mb-4" />
          <h1 className="text-xl font-semibold text-white mb-2">Imóvel não encontrado</h1>
          <p className="text-sm text-slate-400">
            Este código não existe ou o imóvel não está mais disponível. Fale com a Maria
            para receber outras opções alinhadas ao seu perfil.
          </p>
          <a
            href={whatsappLink}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 mt-6 px-4 py-2.5 rounded-lg bg-gradient-to-r from-cyan-600 to-teal-600 text-white text-sm font-medium hover:from-cyan-500 hover:to-teal-500 transition-all"
          >
            <MessageCircle className="w-4 h-4" />
            Conversar com a Maria
          </a>
        </div>
      </PageShell>
    );
  }

  const photos = property.photos.length ? property.photos : [];
  const cover = photos[activePhoto] ?? null;
  const price =
    property.transaction === 'aluguel'
      ? `${brl(property.price_rent)} / mês`
      : property.transaction === 'venda_aluguel'
        ? `Venda ${brl(property.price_sale)} · Aluguel ${brl(property.price_rent)} / mês`
        : brl(property.price_sale ?? property.price_rent);

  return (
    <PageShell whatsappLink={whatsappLink}>
      <article className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 flex flex-col gap-8">
        {/* Hero header */}
        <header className="flex flex-col gap-3">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
              {property.code ?? '—'}
            </span>
            {property.type && <span>{TYPE_LABEL[property.type]}</span>}
            {property.transaction && (
              <>
                <span>·</span>
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                  {TRANSACTION_LABEL[property.transaction]}
                </span>
              </>
            )}
            <span
              className={`text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-md border ${STATUS_STYLES[property.status]}`}
            >
              {STATUS_LABEL[property.status]}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white leading-tight">
            {property.title ?? 'Imóvel sem título'}
          </h1>
          {(property.neighborhood || property.city) && (
            <p className="text-sm text-slate-400 flex items-center gap-1.5">
              <MapPin className="w-4 h-4" />
              {[property.address, property.neighborhood, property.city, property.state]
                .filter(Boolean)
                .join(', ')}
            </p>
          )}
          <div className="text-2xl sm:text-3xl font-bold text-cyan-400">{price}</div>
        </header>

        {/* Gallery */}
        <section className="flex flex-col gap-3">
          <div className="relative w-full overflow-hidden rounded-2xl bg-slate-900 border border-slate-800 aspect-[4/3] sm:aspect-[16/9]">
            {cover ? (
              <img src={cover} alt={property.title ?? 'Imóvel'} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-slate-600">
                <ImageOff className="w-12 h-12" />
              </div>
            )}
          </div>
          {photos.length > 1 && (
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
              {photos.map((src, idx) => (
                <button
                  type="button"
                  key={src + idx}
                  onClick={() => setActivePhoto(idx)}
                  className={`aspect-square rounded-lg overflow-hidden border transition-all ${
                    idx === activePhoto
                      ? 'border-cyan-500 ring-2 ring-cyan-500/30'
                      : 'border-slate-800 hover:border-slate-700'
                  }`}
                  aria-label={`Ver foto ${idx + 1}`}
                >
                  <img src={src} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Ficha técnica */}
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
            Ficha técnica
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3">
            <SpecCard
              icon={Bed}
              label={property.suites > 0 ? `Quartos (${property.suites} suíte${property.suites > 1 ? 's' : ''})` : 'Quartos'}
              value={property.bedrooms || '—'}
            />
            <SpecCard icon={Bath} label="Banheiros" value={property.bathrooms || '—'} />
            <SpecCard icon={Car} label="Vagas" value={property.parking_spots || '—'} />
            {property.area_util != null && (
              <SpecCard icon={Ruler} label="Área útil" value={`${property.area_util} m²`} />
            )}
            {property.area_total != null && (
              <SpecCard icon={Home} label="Área total" value={`${property.area_total} m²`} />
            )}
            {property.year_built != null && (
              <SpecCard icon={Calendar} label="Ano de construção" value={property.year_built} />
            )}
            {property.condominium_fee != null && (
              <SpecCard icon={DollarSign} label="Condomínio" value={`${brl(property.condominium_fee)} / mês`} />
            )}
            {property.iptu_annual != null && (
              <SpecCard icon={DollarSign} label="IPTU anual" value={brl(property.iptu_annual)} />
            )}
          </div>
        </section>

        {/* Diferenciais */}
        {property.features.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <Sparkles className="w-4 h-4" />
              Diferenciais
            </h2>
            <div className="flex flex-wrap gap-2">
              {property.features.map((f) => (
                <span
                  key={f}
                  className="text-xs px-2.5 py-1 rounded-md bg-cyan-500/10 text-cyan-300 border border-cyan-500/20"
                >
                  {humanizeFeature(f)}
                </span>
              ))}
            </div>
          </section>
        )}

        {/* Descrição */}
        {property.description && (
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
              Sobre o imóvel
            </h2>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed whitespace-pre-line">
              {property.description}
            </p>
          </section>
        )}

        {/* CTA inferior */}
        <section className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 sticky bottom-0 sm:static py-4 sm:py-0 bg-slate-950 sm:bg-transparent border-t sm:border-0 border-slate-800/80">
          <a
            href={whatsappLink}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 text-white font-medium hover:from-cyan-500 hover:to-teal-500 shadow-[0_0_18px_rgba(6,182,212,0.25)] transition-all"
          >
            <MessageCircle className="w-4 h-4" />
            Tenho interesse, falar com corretor
          </a>
          <a
            href={visitLink}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-slate-700 bg-slate-900 text-slate-100 font-medium hover:bg-slate-800 hover:border-slate-600 transition-all"
          >
            <Calendar className="w-4 h-4" />
            Agendar visita
          </a>
        </section>
      </article>
    </PageShell>
  );
};

export default PublicProperty;

// ============= subcomponents =============

const PageShell: React.FC<{ children: React.ReactNode; whatsappLink?: string }> = ({
  children,
  whatsappLink,
}) => {
  const fallbackLink = `https://wa.me/${WHATSAPP_NUMBER}`;
  return (
    <div className="min-h-screen bg-slate-950 text-slate-50">
      <header className="sticky top-0 z-30 bg-slate-950/85 backdrop-blur-md border-b border-slate-800/60">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-cyan-500/30 flex items-center justify-center">
              <Home className="w-4 h-4 text-cyan-400" />
            </div>
            <span className="text-sm font-semibold text-white tracking-tight">FS Íntimos</span>
          </div>
          <a
            href={whatsappLink ?? fallbackLink}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-cyan-300 hover:text-cyan-200 transition-colors px-3 py-1.5 rounded-lg border border-cyan-500/20 hover:border-cyan-500/40 bg-cyan-500/5"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Conversar com a Maria
          </a>
        </div>
      </header>
      {children}
      <footer className="max-w-5xl mx-auto px-4 sm:px-6 py-10 mt-10 border-t border-slate-800/60 text-xs text-slate-500 text-center">
        Esta página é pública. As informações são fornecidas pela imobiliária e podem mudar sem aviso prévio.
      </footer>
    </div>
  );
};

const SpecCard: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: React.ReactNode;
}> = ({ icon: Icon, label, value }) => (
  <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-3 flex flex-col gap-1">
    <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
      <Icon className="w-3.5 h-3.5" />
      <span>{label}</span>
    </div>
    <span className="text-sm font-semibold text-white">{value}</span>
  </div>
);
