import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Search,
  Plus,
  Bed,
  Bath,
  Car,
  Ruler,
  MapPin,
  Loader2,
  Pencil,
  Trash2,
  Upload,
  X,
  Star,
} from 'lucide-react';
import { Button } from './Button';
import { api } from '../services/api';
import type {
  Property,
  PropertyFilters,
  PropertyInterest,
  PropertyStatus,
  PropertyTransaction,
  PropertyType,
} from '../types';
import { toast } from 'sonner';

const TYPE_OPTIONS: { value: PropertyType; label: string }[] = [
  { value: 'apartamento', label: 'Apartamento' },
  { value: 'casa', label: 'Casa' },
  { value: 'cobertura', label: 'Cobertura' },
  { value: 'loft', label: 'Loft' },
  { value: 'sobrado', label: 'Sobrado' },
  { value: 'comercial', label: 'Comercial' },
  { value: 'lote', label: 'Lote' },
  { value: 'galpao', label: 'Galpão' },
];

const TRANSACTION_OPTIONS: { value: PropertyTransaction; label: string }[] = [
  { value: 'venda', label: 'Venda' },
  { value: 'aluguel', label: 'Aluguel' },
  { value: 'venda_aluguel', label: 'Venda e aluguel' },
  { value: 'permuta', label: 'Permuta' },
];

const STATUS_OPTIONS: { value: PropertyStatus; label: string }[] = [
  { value: 'disponivel', label: 'Disponível' },
  { value: 'reservado', label: 'Reservado' },
  { value: 'vendido', label: 'Vendido' },
  { value: 'alugado', label: 'Alugado' },
  { value: 'indisponivel', label: 'Indisponível' },
];

const FEATURE_OPTIONS = [
  'piscina',
  'elevador',
  'varanda_gourmet',
  'churrasqueira',
  'portaria_24h',
  'academia',
  'salao_de_festas',
  'playground',
  'pet_friendly',
  'mobiliado',
  'semi_mobiliado',
  'vista_mar',
  'vista_montanha',
  'lazer_completo',
];

const FEATURE_LABELS: Record<string, string> = {
  piscina: 'Piscina',
  elevador: 'Elevador',
  varanda_gourmet: 'Varanda gourmet',
  churrasqueira: 'Churrasqueira',
  portaria_24h: 'Portaria 24h',
  academia: 'Academia',
  salao_de_festas: 'Salão de festas',
  playground: 'Playground',
  pet_friendly: 'Pet-friendly',
  mobiliado: 'Mobiliado',
  semi_mobiliado: 'Semi-mobiliado',
  vista_mar: 'Vista mar',
  vista_montanha: 'Vista montanha',
  lazer_completo: 'Lazer completo',
};

const STATUS_STYLES: Record<PropertyStatus, string> = {
  disponivel: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  reservado: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  vendido: 'bg-slate-700/40 text-slate-300 border-slate-700',
  alugado: 'bg-slate-700/40 text-slate-300 border-slate-700',
  indisponivel: 'bg-slate-800 text-slate-500 border-slate-700',
};

const STATUS_LABEL: Record<PropertyStatus, string> = {
  disponivel: 'Disponível',
  reservado: 'Reservado',
  vendido: 'Vendido',
  alugado: 'Alugado',
  indisponivel: 'Indisponível',
};

const INTEREST_STYLES: Record<string, string> = {
  high: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  medium: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20',
  low: 'bg-slate-700/40 text-slate-300 border-slate-700',
};

function formatBRL(value: number | null | undefined): string {
  if (value == null) return '—';
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
}

function typeLabel(t: PropertyType | null): string {
  return TYPE_OPTIONS.find((o) => o.value === t)?.label ?? '—';
}

function transactionLabel(t: PropertyTransaction | null): string {
  return TRANSACTION_OPTIONS.find((o) => o.value === t)?.label ?? '—';
}

const PLACEHOLDER_PHOTO = (label: string) =>
  `https://ui-avatars.com/api/?name=${encodeURIComponent(label || 'IM')}&background=0f172a&color=22d3ee&size=400&bold=true`;

interface PropertyFormState {
  code: string;
  title: string;
  type: PropertyType;
  transaction: PropertyTransaction;
  status: PropertyStatus;
  price_sale: string;
  price_rent: string;
  address: string;
  neighborhood: string;
  city: string;
  state: string;
  zipcode: string;
  area_total: string;
  area_util: string;
  bedrooms: string;
  suites: string;
  bathrooms: string;
  parking_spots: string;
  condominium_fee: string;
  iptu_annual: string;
  year_built: string;
  features: string[];
  photos: string[];
  description: string;
  is_featured: boolean;
}

const EMPTY_FORM: PropertyFormState = {
  code: '',
  title: '',
  type: 'apartamento',
  transaction: 'venda',
  status: 'disponivel',
  price_sale: '',
  price_rent: '',
  address: '',
  neighborhood: '',
  city: 'São Paulo',
  state: 'SP',
  zipcode: '',
  area_total: '',
  area_util: '',
  bedrooms: '',
  suites: '',
  bathrooms: '',
  parking_spots: '',
  condominium_fee: '',
  iptu_annual: '',
  year_built: '',
  features: [],
  photos: [],
  description: '',
  is_featured: false,
};

const Properties: React.FC = () => {
  const [items, setItems] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<PropertyFilters>({
    type: 'all',
    transaction: 'all',
    status: 'all',
  });
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Property | null>(null);
  const [editing, setEditing] = useState<Property | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.fetchProperties({ ...filters, search });
      setItems(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.type, filters.transaction, filters.status]);

  const filtered = useMemo(() => {
    if (!search) return items;
    const term = search.toLowerCase();
    return items.filter(
      (p) =>
        (p.code ?? '').toLowerCase().includes(term) ||
        (p.title ?? '').toLowerCase().includes(term) ||
        (p.neighborhood ?? '').toLowerCase().includes(term),
    );
  }, [items, search]);

  const handleSaved = async () => {
    setShowCreate(false);
    setEditing(null);
    await load();
  };

  const handleDelete = async (p: Property) => {
    if (!window.confirm(`Excluir imóvel ${p.code ?? p.title ?? p.id}? Esta ação não pode ser desfeita.`)) return;
    try {
      await api.deleteProperty(p.id);
      toast.success('Imóvel excluído.');
      setSelected(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="p-8 h-full overflow-y-auto bg-slate-950 text-slate-50">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-6 gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white">Catálogo de Imóveis</h2>
          <p className="text-sm text-slate-400 mt-1">
            Catálogo da loja. Esses são os produtos que a Maria oferece nos atendimentos.
          </p>
        </div>
        <Button onClick={() => setShowCreate(true)}>
          <Plus className="w-4 h-4 mr-2" />
          Novo imóvel
        </Button>
      </div>

      <div className="flex flex-col lg:flex-row items-stretch gap-3 mb-6 bg-slate-900/50 p-3 rounded-xl border border-slate-800">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
          <input
            type="text"
            placeholder="Buscar por código, título ou bairro"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-500/50 placeholder:text-slate-600 transition-all"
          />
        </div>
        <SelectFilter
          value={filters.type ?? 'all'}
          onChange={(v) => setFilters({ ...filters, type: v as PropertyFilters['type'] })}
          options={[{ value: 'all', label: 'Todos os tipos' }, ...TYPE_OPTIONS]}
        />
        <SelectFilter
          value={filters.transaction ?? 'all'}
          onChange={(v) => setFilters({ ...filters, transaction: v as PropertyFilters['transaction'] })}
          options={[{ value: 'all', label: 'Todas as transações' }, ...TRANSACTION_OPTIONS]}
        />
        <SelectFilter
          value={filters.status ?? 'all'}
          onChange={(v) => setFilters({ ...filters, status: v as PropertyFilters['status'] })}
          options={[{ value: 'all', label: 'Todos os status' }, ...STATUS_OPTIONS]}
        />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-slate-400 gap-2">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span className="text-sm">Carregando imóveis…</span>
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState onCreate={() => setShowCreate(true)} hasFilters={!!(search || items.length)} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => (
            <PropertyCard key={p.id} property={p} onClick={() => setSelected(p)} />
          ))}
        </div>
      )}

      {selected && (
        <PropertyDetailDialog
          property={selected}
          onClose={() => setSelected(null)}
          onEdit={() => {
            setEditing(selected);
            setSelected(null);
          }}
          onDelete={() => handleDelete(selected)}
        />
      )}

      {(showCreate || editing) && (
        <PropertyFormDialog
          initial={editing ?? null}
          onClose={() => {
            setShowCreate(false);
            setEditing(null);
          }}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
};

export default Properties;

// ============= subcomponents =============

const SelectFilter: React.FC<{
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}> = ({ value, onChange, options }) => (
  <select
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className="px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-500/50 min-w-[160px]"
  >
    {options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
);

const EmptyState: React.FC<{ onCreate: () => void; hasFilters: boolean }> = ({ onCreate, hasFilters }) => (
  <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-12 text-center flex flex-col items-center gap-3">
    <Building2 className="w-12 h-12 text-slate-600" />
    {hasFilters ? (
      <>
        <h3 className="text-lg font-semibold text-white">Nenhum imóvel encontrado</h3>
        <p className="text-sm text-slate-400 max-w-md">
          Ajuste os filtros ou a busca para ver outros imóveis da carteira.
        </p>
      </>
    ) : (
      <>
        <h3 className="text-lg font-semibold text-white">Catálogo vazio</h3>
        <p className="text-sm text-slate-400 max-w-md">
          Cadastre o primeiro imóvel para que a Maria possa recomendá-lo aos leads no WhatsApp.
        </p>
        <Button onClick={onCreate} className="mt-2">
          <Plus className="w-4 h-4 mr-2" />
          Cadastre seu primeiro imóvel
        </Button>
      </>
    )}
  </div>
);

const PropertyCard: React.FC<{ property: Property; onClick: () => void }> = ({ property, onClick }) => {
  const cover = property.photos[0] ?? PLACEHOLDER_PHOTO(property.code ?? property.title ?? 'Imóvel');
  const price =
    property.transaction === 'aluguel'
      ? `${formatBRL(property.price_rent)} /mês`
      : formatBRL(property.price_sale ?? property.price_rent);
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left bg-slate-900/50 border border-slate-800 rounded-xl overflow-hidden hover:border-cyan-500/40 hover:shadow-[0_0_20px_rgba(6,182,212,0.15)] transition-all group"
    >
      <div className="relative aspect-[16/10] bg-slate-950 overflow-hidden">
        <img src={cover} alt="" className="w-full h-full object-cover" />
        {property.is_featured && (
          <span className="absolute top-3 left-3 inline-flex items-center gap-1 text-[10px] uppercase tracking-wider font-bold px-2 py-1 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <Star className="w-3 h-3" /> Destaque
          </span>
        )}
        <span
          className={`absolute top-3 right-3 text-[10px] uppercase tracking-wider font-bold px-2 py-1 rounded-md border ${STATUS_STYLES[property.status]}`}
        >
          {STATUS_LABEL[property.status]}
        </span>
      </div>
      <div className="p-4 flex flex-col gap-2">
        <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{property.code ?? '—'}</span>
          <span>{typeLabel(property.type)}</span>
          <span>·</span>
          <span>{transactionLabel(property.transaction)}</span>
        </div>
        <h3 className="text-base font-semibold text-white line-clamp-1">{property.title ?? 'Sem título'}</h3>
        <div className="flex items-center gap-1.5 text-xs text-slate-400">
          <MapPin className="w-3 h-3" />
          <span className="line-clamp-1">
            {property.neighborhood ?? '—'}
            {property.city ? ` · ${property.city}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400 mt-1">
          <SpecBadge icon={Bed} value={property.bedrooms} label="quartos" />
          <SpecBadge icon={Bath} value={property.bathrooms} label="banheiros" />
          <SpecBadge icon={Car} value={property.parking_spots} label="vagas" />
          {property.area_util != null && (
            <SpecBadge icon={Ruler} value={`${property.area_util}m²`} label="útil" />
          )}
        </div>
        <div className="mt-2 text-base font-bold text-cyan-400">{price}</div>
      </div>
    </button>
  );
};

const SpecBadge: React.FC<{ icon: React.ComponentType<{ className?: string }>; value: number | string; label: string }> = ({
  icon: Icon,
  value,
  label,
}) => (
  <span className="inline-flex items-center gap-1" title={label}>
    <Icon className="w-3.5 h-3.5 text-slate-500" />
    <span className="font-medium text-slate-300">{value || 0}</span>
  </span>
);

// ============= Detail dialog =============

const PropertyDetailDialog: React.FC<{
  property: Property;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}> = ({ property, onClose, onEdit, onDelete }) => {
  const [interests, setInterests] = useState<PropertyInterest[]>([]);
  const [loadingInterests, setLoadingInterests] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoadingInterests(true);
    api
      .fetchInterestsByProperty(property.id)
      .then((data) => {
        if (alive) setInterests(data);
      })
      .finally(() => alive && setLoadingInterests(false));
    return () => {
      alive = false;
    };
  }, [property.id]);

  const photos = property.photos.length ? property.photos : [PLACEHOLDER_PHOTO(property.code ?? property.title ?? 'IM')];

  return (
    <DialogShell onClose={onClose} maxWidth="max-w-5xl">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{property.code ?? '—'}</span>
            <span>{typeLabel(property.type)}</span>
            <span>·</span>
            <span>{transactionLabel(property.transaction)}</span>
            <span
              className={`text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-md border ${STATUS_STYLES[property.status]}`}
            >
              {STATUS_LABEL[property.status]}
            </span>
          </div>
          <h2 className="text-2xl font-bold text-white mt-1">{property.title ?? 'Sem título'}</h2>
          <p className="text-sm text-slate-400 mt-1 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5" />
            {property.address ? `${property.address}, ` : ''}
            {property.neighborhood ?? '—'}
            {property.city ? ` · ${property.city}` : ''}
            {property.state ? `/${property.state}` : ''}
          </p>
        </div>
        <button
          onClick={onClose}
          className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
          aria-label="Fechar"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-6">
        <img src={photos[0]} alt="" className="col-span-2 row-span-2 w-full h-full object-cover rounded-lg aspect-[4/3]" />
        {photos.slice(1, 5).map((src, i) => (
          <img key={i} src={src} alt="" className="w-full h-full object-cover rounded-lg aspect-square" />
        ))}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <SpecBlock label="Quartos" value={property.bedrooms} />
        <SpecBlock label="Suítes" value={property.suites} />
        <SpecBlock label="Banheiros" value={property.bathrooms} />
        <SpecBlock label="Vagas" value={property.parking_spots} />
        <SpecBlock label="Área útil" value={property.area_util != null ? `${property.area_util} m²` : '—'} />
        <SpecBlock label="Área total" value={property.area_total != null ? `${property.area_total} m²` : '—'} />
        <SpecBlock label="Condomínio" value={formatBRL(property.condominium_fee)} />
        <SpecBlock label="IPTU anual" value={formatBRL(property.iptu_annual)} />
        <SpecBlock label="Ano de construção" value={property.year_built ?? '—'} />
      </div>

      {property.features.length > 0 && (
        <div className="mb-6">
          <h3 className="text-xs uppercase tracking-wider text-slate-500 font-semibold mb-2">Diferenciais</h3>
          <div className="flex flex-wrap gap-2">
            {property.features.map((f) => (
              <span
                key={f}
                className="text-xs px-2.5 py-1 rounded-md bg-cyan-500/10 text-cyan-300 border border-cyan-500/20"
              >
                {FEATURE_LABELS[f] ?? f}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="mb-6">
        <h3 className="text-xs uppercase tracking-wider text-slate-500 font-semibold mb-2">Preços</h3>
        <div className="grid grid-cols-2 gap-3">
          <SpecBlock label="Venda" value={formatBRL(property.price_sale)} />
          <SpecBlock label="Aluguel" value={property.price_rent != null ? `${formatBRL(property.price_rent)} /mês` : '—'} />
        </div>
      </div>

      {property.description && (
        <div className="mb-6">
          <h3 className="text-xs uppercase tracking-wider text-slate-500 font-semibold mb-2">Descrição</h3>
          <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">{property.description}</p>
        </div>
      )}

      <div className="mb-6">
        <h3 className="text-xs uppercase tracking-wider text-slate-500 font-semibold mb-2">Leads interessados</h3>
        {loadingInterests ? (
          <p className="text-sm text-slate-500">Carregando…</p>
        ) : interests.length === 0 ? (
          <p className="text-sm text-slate-500">
            Nenhum lead manifestou interesse ainda. Quando a Maria recomendar este imóvel ou um cliente reagir, aparecerá aqui.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {interests.map((i) => (
              <li
                key={i.id}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-slate-800 bg-slate-900/50"
              >
                <div className="flex flex-col">
                  <span className="text-sm font-medium text-white">
                    {i.contact?.name ?? i.contact?.phone_number ?? '—'}
                  </span>
                  {i.notes && <span className="text-xs text-slate-500 line-clamp-1">{i.notes}</span>}
                </div>
                <span
                  className={`text-[10px] uppercase tracking-wider font-bold px-2 py-1 rounded-md border ${INTEREST_STYLES[i.interest_level]}`}
                >
                  {i.interest_level === 'high' ? 'Alto' : i.interest_level === 'medium' ? 'Médio' : 'Baixo'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-slate-800 pt-4">
        <Button variant="danger" onClick={onDelete}>
          <Trash2 className="w-4 h-4 mr-2" />
          Excluir
        </Button>
        <Button variant="outline" onClick={onEdit}>
          <Pencil className="w-4 h-4 mr-2" />
          Editar
        </Button>
      </div>
    </DialogShell>
  );
};

const SpecBlock: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="bg-slate-900/50 border border-slate-800 rounded-lg p-3">
    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">{label}</div>
    <div className="text-sm font-semibold text-white">{value}</div>
  </div>
);

// ============= Form dialog =============

const PropertyFormDialog: React.FC<{
  initial: Property | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}> = ({ initial, onClose, onSaved }) => {
  const [form, setForm] = useState<PropertyFormState>(() => fromProperty(initial));
  const [photoUrlsInput, setPhotoUrlsInput] = useState(form.photos.join('\n'));
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof PropertyFormState>(key: K, value: PropertyFormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const toggleFeature = (f: string) =>
    setForm((prev) => ({
      ...prev,
      features: prev.features.includes(f)
        ? prev.features.filter((x) => x !== f)
        : [...prev.features, f],
    }));

  const handleUpload = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setUploading(true);
    const propertyId = initial?.id ?? 'novo';
    const uploaded: string[] = [];
    for (const file of Array.from(files)) {
      const url = await api.uploadPropertyPhoto(file, propertyId);
      if (url) uploaded.push(url);
    }
    setUploading(false);
    if (uploaded.length) {
      const next = [...form.photos, ...uploaded];
      set('photos', next);
      setPhotoUrlsInput(next.join('\n'));
      toast.success(`${uploaded.length} foto(s) enviada(s).`);
    } else {
      toast.error('Bucket "property-photos" indisponível. Cole URLs no campo abaixo.');
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const onPhotoUrlsBlur = () => {
    const urls = photoUrlsInput
      .split('\n')
      .map((u) => u.trim())
      .filter(Boolean);
    set('photos', urls);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.code.trim() || !form.title.trim()) {
      toast.error('Código e título são obrigatórios.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = toPayload(form);
      if (initial) {
        await api.updateProperty(initial.id, payload);
        toast.success('Imóvel atualizado.');
      } else {
        await api.createProperty(payload);
        toast.success('Imóvel cadastrado.');
      }
      await onSaved();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const showSale = form.transaction === 'venda' || form.transaction === 'venda_aluguel' || form.transaction === 'permuta';
  const showRent = form.transaction === 'aluguel' || form.transaction === 'venda_aluguel';

  return (
    <DialogShell onClose={onClose} maxWidth="max-w-4xl">
      <div className="flex items-start justify-between mb-4">
        <h2 className="text-2xl font-bold text-white">{initial ? 'Editar imóvel' : 'Novo imóvel'}</h2>
        <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white" aria-label="Fechar">
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Código *">
            <input
              required
              value={form.code}
              onChange={(e) => set('code', e.target.value)}
              placeholder="Ex.: AP-0142"
              className="form-input"
            />
          </FormField>
          <FormField label="Título *">
            <input
              required
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder="Ex.: Apto 2 quartos Vila Mariana"
              className="form-input"
            />
          </FormField>
          <FormField label="Tipo">
            <select value={form.type} onChange={(e) => set('type', e.target.value as PropertyType)} className="form-input">
              {TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Transação">
            <select
              value={form.transaction}
              onChange={(e) => set('transaction', e.target.value as PropertyTransaction)}
              className="form-input"
            >
              {TRANSACTION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Status">
            <select value={form.status} onChange={(e) => set('status', e.target.value as PropertyStatus)} className="form-input">
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Em destaque">
            <label className="inline-flex items-center gap-2 mt-2 text-sm text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_featured}
                onChange={(e) => set('is_featured', e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-cyan-500 focus:ring-cyan-500"
              />
              Aparecer com badge "Destaque"
            </label>
          </FormField>

          {showSale && (
            <FormField label="Preço de venda (R$)">
              <input
                type="number"
                min={0}
                step="any"
                value={form.price_sale}
                onChange={(e) => set('price_sale', e.target.value)}
                className="form-input"
                placeholder="650000"
              />
            </FormField>
          )}
          {showRent && (
            <FormField label="Aluguel mensal (R$)">
              <input
                type="number"
                min={0}
                step="any"
                value={form.price_rent}
                onChange={(e) => set('price_rent', e.target.value)}
                className="form-input"
                placeholder="3500"
              />
            </FormField>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <FormField label="Bairro">
            <input value={form.neighborhood} onChange={(e) => set('neighborhood', e.target.value)} className="form-input" />
          </FormField>
          <FormField label="Cidade">
            <input value={form.city} onChange={(e) => set('city', e.target.value)} className="form-input" />
          </FormField>
          <FormField label="UF">
            <input value={form.state} onChange={(e) => set('state', e.target.value.toUpperCase().slice(0, 2))} className="form-input" />
          </FormField>
          <FormField label="CEP">
            <input value={form.zipcode} onChange={(e) => set('zipcode', e.target.value)} className="form-input" placeholder="01310-000" />
          </FormField>
        </div>
        <FormField label="Endereço">
          <input
            value={form.address}
            onChange={(e) => set('address', e.target.value)}
            className="form-input"
            placeholder="Rua, número, complemento"
          />
        </FormField>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <FormField label="Quartos">
            <input type="number" min={0} value={form.bedrooms} onChange={(e) => set('bedrooms', e.target.value)} className="form-input" />
          </FormField>
          <FormField label="Suítes">
            <input type="number" min={0} value={form.suites} onChange={(e) => set('suites', e.target.value)} className="form-input" />
          </FormField>
          <FormField label="Banheiros">
            <input type="number" min={0} value={form.bathrooms} onChange={(e) => set('bathrooms', e.target.value)} className="form-input" />
          </FormField>
          <FormField label="Vagas">
            <input
              type="number"
              min={0}
              value={form.parking_spots}
              onChange={(e) => set('parking_spots', e.target.value)}
              className="form-input"
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <FormField label="Área útil (m²)">
            <input type="number" min={0} value={form.area_util} onChange={(e) => set('area_util', e.target.value)} className="form-input" />
          </FormField>
          <FormField label="Área total (m²)">
            <input type="number" min={0} value={form.area_total} onChange={(e) => set('area_total', e.target.value)} className="form-input" />
          </FormField>
          <FormField label="Ano de construção">
            <input type="number" min={0} value={form.year_built} onChange={(e) => set('year_built', e.target.value)} className="form-input" />
          </FormField>
          <FormField label="Condomínio mensal (R$)">
            <input
              type="number"
              min={0}
              value={form.condominium_fee}
              onChange={(e) => set('condominium_fee', e.target.value)}
              className="form-input"
            />
          </FormField>
          <FormField label="IPTU anual (R$)">
            <input type="number" min={0} value={form.iptu_annual} onChange={(e) => set('iptu_annual', e.target.value)} className="form-input" />
          </FormField>
        </div>

        <FormField label="Diferenciais">
          <div className="flex flex-wrap gap-2">
            {FEATURE_OPTIONS.map((f) => {
              const active = form.features.includes(f);
              return (
                <button
                  type="button"
                  key={f}
                  onClick={() => toggleFeature(f)}
                  className={`text-xs px-2.5 py-1 rounded-md border transition-colors ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {FEATURE_LABELS[f] ?? f}
                </button>
              );
            })}
          </div>
        </FormField>

        <FormField label="Fotos">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => handleUpload(e.target.files)}
                className="hidden"
              />
              <Button
                variant="outline"
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
              >
                <Upload className="w-4 h-4 mr-2" />
                {uploading ? 'Enviando…' : 'Enviar fotos'}
              </Button>
              <span className="text-xs text-slate-500">
                Bucket recomendado: <code className="px-1 bg-slate-900 rounded">property-photos</code>
              </span>
            </div>
            <textarea
              rows={3}
              value={photoUrlsInput}
              onChange={(e) => setPhotoUrlsInput(e.target.value)}
              onBlur={onPhotoUrlsBlur}
              placeholder="Ou cole URLs públicas (uma por linha)"
              className="form-input font-mono text-xs"
            />
            {form.photos.length > 0 && (
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 mt-1">
                {form.photos.map((url, i) => (
                  <div key={url + i} className="relative aspect-square rounded-lg overflow-hidden bg-slate-900 border border-slate-800">
                    <img src={url} alt="" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => {
                        const next = form.photos.filter((_, idx) => idx !== i);
                        set('photos', next);
                        setPhotoUrlsInput(next.join('\n'));
                      }}
                      className="absolute top-1 right-1 bg-slate-950/80 text-slate-300 hover:text-red-400 rounded p-1"
                      aria-label="Remover foto"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </FormField>

        <FormField label="Descrição">
          <textarea
            rows={5}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            className="form-input"
            placeholder="Texto livre que a Maria pode usar como referência ao recomendar este imóvel."
          />
        </FormField>

        <div className="flex justify-end gap-2 border-t border-slate-800 pt-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Salvando…' : initial ? 'Salvar alterações' : 'Cadastrar imóvel'}
          </Button>
        </div>
      </form>

      <style>{`
        .form-input {
          width: 100%;
          padding: 0.625rem 0.875rem;
          border-radius: 0.5rem;
          background: rgb(2 6 23);
          border: 1px solid rgb(30 41 59);
          font-size: 0.875rem;
          color: rgb(226 232 240);
          transition: all 150ms;
        }
        .form-input:focus {
          outline: none;
          border-color: rgba(6, 182, 212, 0.5);
          box-shadow: 0 0 0 2px rgba(6, 182, 212, 0.25);
        }
        .form-input::placeholder { color: rgb(71 85 105); }
      `}</style>
    </DialogShell>
  );
};

const FormField: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">{label}</span>
    {children}
  </label>
);

const DialogShell: React.FC<{ onClose: () => void; children: React.ReactNode; maxWidth?: string }> = ({
  onClose,
  children,
  maxWidth = 'max-w-3xl',
}) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto"
    onClick={onClose}
  >
    <div
      onClick={(e) => e.stopPropagation()}
      className={`${maxWidth} w-full bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 max-h-[90vh] overflow-y-auto`}
    >
      {children}
    </div>
  </div>
);

// ============= form helpers =============

function fromProperty(p: Property | null): PropertyFormState {
  if (!p) return EMPTY_FORM;
  const numStr = (n: number | null | undefined) => (n == null ? '' : String(n));
  return {
    code: p.code ?? '',
    title: p.title ?? '',
    type: p.type ?? 'apartamento',
    transaction: p.transaction ?? 'venda',
    status: p.status,
    price_sale: numStr(p.price_sale),
    price_rent: numStr(p.price_rent),
    address: p.address ?? '',
    neighborhood: p.neighborhood ?? '',
    city: p.city ?? 'São Paulo',
    state: p.state ?? 'SP',
    zipcode: p.zipcode ?? '',
    area_total: numStr(p.area_total),
    area_util: numStr(p.area_util),
    bedrooms: numStr(p.bedrooms),
    suites: numStr(p.suites),
    bathrooms: numStr(p.bathrooms),
    parking_spots: numStr(p.parking_spots),
    condominium_fee: numStr(p.condominium_fee),
    iptu_annual: numStr(p.iptu_annual),
    year_built: numStr(p.year_built),
    features: p.features,
    photos: p.photos,
    description: p.description ?? '',
    is_featured: p.is_featured,
  };
}

function toPayload(form: PropertyFormState): Partial<Property> {
  const num = (v: string): number | null => {
    if (!v.trim()) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const int = (v: string): number => {
    if (!v.trim()) return 0;
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? n : 0;
  };
  return {
    code: form.code.trim() || null,
    title: form.title.trim() || null,
    type: form.type,
    transaction: form.transaction,
    status: form.status,
    price_sale: num(form.price_sale),
    price_rent: num(form.price_rent),
    address: form.address.trim() || null,
    neighborhood: form.neighborhood.trim() || null,
    city: form.city.trim() || null,
    state: form.state.trim() || null,
    zipcode: form.zipcode.trim() || null,
    area_total: num(form.area_total),
    area_util: num(form.area_util),
    bedrooms: int(form.bedrooms),
    suites: int(form.suites),
    bathrooms: int(form.bathrooms),
    parking_spots: int(form.parking_spots),
    condominium_fee: num(form.condominium_fee),
    iptu_annual: num(form.iptu_annual),
    year_built: form.year_built.trim() ? Math.floor(Number(form.year_built)) : null,
    features: form.features,
    photos: form.photos,
    description: form.description.trim() || null,
    is_featured: form.is_featured,
  };
}
