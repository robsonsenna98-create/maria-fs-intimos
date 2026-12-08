import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Package, AlertTriangle, Loader2, RefreshCw, Plus, Minus } from 'lucide-react';
import { Button } from './Button';
import { api } from '../services/api';
import type { FSProduct, FSStockMovement } from '../types';
import { toast } from 'sonner';

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/**
 * Produtos FS Íntimos — lê do banco compartilhado do CRM
 * (public.products + public.product_variants + public.product_categories).
 * Não cria tabelas duplicadas e não edita produtos aqui: o cadastro de
 * produtos é feito no CRM; aqui a Maria consulta preço/estoque reais e
 * ajusta estoque somente via stock_movements (entrada/ajuste).
 */
const Products: React.FC = () => {
  const [products, setProducts] = useState<FSProduct[]>([]);
  const [categories, setCategories] = useState<{ id: string; nome: string; slug: string }[]>([]);
  const [movements, setMovements] = useState<FSStockMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [tab, setTab] = useState<'produtos' | 'movimentacoes'>('produtos');
  const [adjusting, setAdjusting] = useState<{ produto: FSProduct; varianteId: string } | null>(null);
  const [adjTipo, setAdjTipo] = useState<'entrada' | 'ajuste'>('entrada');
  const [adjQtd, setAdjQtd] = useState(1);
  const [adjMotivo, setAdjMotivo] = useState('Ajuste de estoque');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cats, prods, movs] = await Promise.all([
        api.fetchProductCategories(),
        api.fetchProducts({ search: search || undefined, categoria_slug: category === 'all' ? undefined : category, only_in_stock: onlyInStock }),
        api.fetchStockMovements(),
      ]);
      setCategories(cats);
      setProducts(prods);
      setMovements(movs);
    } catch (e) {
      console.error('[Products] load error:', e);
      toast.error('Não foi possível carregar os produtos do CRM.');
    } finally {
      setLoading(false);
    }
  }, [search, category, onlyInStock]);

  useEffect(() => { load(); }, [load]);

  const productName = useMemo(() => {
    const map = new Map<string, string>();
    products.forEach((p) => map.set(p.id, p.nome));
    return map;
  }, [products]);

  const lowStockCount = products.reduce(
    (acc, p) => acc + p.variants.filter((v) => v.estoque <= p.estoque_minimo).length,
    0,
  );

  const handleAdjust = async () => {
    if (!adjusting) return;
    setSaving(true);
    try {
      const res = await api.adjustStock({
        produto_id: adjusting.produto.id,
        variante_id: adjusting.varianteId,
        tipo: adjTipo,
        quantidade: adjQtd,
        motivo: adjMotivo.trim() || 'Ajuste de estoque',
      });
      toast.success(`Estoque atualizado. Saldo agora: ${res.saldo_apos}.`);
      setAdjusting(null);
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível ajustar o estoque.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Package className="w-6 h-6 text-primary" /> Produtos
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Catálogo da FS Íntimos direto do CRM — preço e estoque reais.
            Baixa de venda é feita pela Maria ao fechar o pedido.
          </p>
          {lowStockCount > 0 && (
            <p className="text-sm text-amber-400 mt-2 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" /> {lowStockCount} {lowStockCount === 1 ? 'variação com' : 'variações com'} estoque baixo (≤ mínimo).
            </p>
          )}
        </div>
        <Button variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className="w-4 h-4 mr-2" /> Atualizar
        </Button>
      </div>

      <div className="flex gap-2">
        <button onClick={() => setTab('produtos')} className={`px-4 py-2 rounded-lg text-sm font-medium ${tab === 'produtos' ? 'bg-primary text-white' : 'bg-slate-800 text-slate-300'}`}>Produtos</button>
        <button onClick={() => setTab('movimentacoes')} className={`px-4 py-2 rounded-lg text-sm font-medium ${tab === 'movimentacoes' ? 'bg-primary text-white' : 'bg-slate-800 text-slate-300'}`}>Movimentações</button>
      </div>

      {tab === 'produtos' && (
        <>
          <div className="flex gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar produto..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder:text-slate-500"
              />
            </div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="all">Todas as categorias</option>
              {categories.map((c) => (
                <option key={c.id} value={c.slug}>{c.nome}</option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={onlyInStock} onChange={(e) => setOnlyInStock(e.target.checked)} />
              Só com estoque
            </label>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /> Carregando produtos...</div>
          ) : products.length === 0 ? (
            <p className="text-slate-400 text-sm">Nenhum produto encontrado. Cadastre os produtos no CRM da FS Íntimos.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {products.map((p) => (
                <div key={p.id} className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-3">
                  <div>
                    <h3 className="font-semibold text-white text-sm leading-snug">{p.nome}</h3>
                    <p className="text-xs text-slate-500">{p.categoria?.nome ?? 'Sem categoria'}{p.material ? ` · ${p.material}` : ''}</p>
                    <p className="text-lg font-bold text-emerald-400 mt-1">{formatBRL(p.preco)}</p>
                    <p className="text-xs text-slate-400">Estoque total: <b className="text-white">{p.estoque_total}</b></p>
                  </div>
                  <div className="space-y-1.5">
                    {p.variants.map((v) => {
                      const low = v.estoque <= p.estoque_minimo;
                      return (
                        <div key={v.id} className="flex items-center justify-between gap-2 text-xs bg-slate-800/60 rounded-lg px-2.5 py-2">
                          <span className="text-slate-200">{v.cor} · {v.tamanho} — {formatBRL(v.preco)}</span>
                          <span className="flex items-center gap-2">
                            <span className={low ? 'text-amber-400 font-semibold' : 'text-slate-300'}>
                              {v.estoque} un.{low ? ' ⚠ baixo' : ''}
                            </span>
                            <button
                              title="Ajustar estoque"
                              onClick={() => { setAdjusting({ produto: p, varianteId: v.id }); setAdjTipo('entrada'); setAdjQtd(1); setAdjMotivo('Ajuste de estoque'); }}
                              className="text-cyan-400 hover:text-cyan-300"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {adjusting && (
            <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
              <div className="bg-slate-900 border border-slate-700 rounded-xl p-5 w-full max-w-sm space-y-4">
                <h3 className="font-bold text-white">Ajustar estoque</h3>
                <p className="text-sm text-slate-400">{adjusting.produto.nome}</p>
                <div className="space-y-3">
                  <label className="block text-xs text-slate-400">Tipo
                    <select value={adjTipo} onChange={(e) => setAdjTipo(e.target.value as 'entrada' | 'ajuste')} className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white">
                      <option value="entrada">Entrada (aumenta)</option>
                      <option value="ajuste">Ajuste (pode ser negativo)</option>
                    </select>
                  </label>
                  <label className="block text-xs text-slate-400">Quantidade
                    <input type="number" value={adjQtd} onChange={(e) => setAdjQtd(Number(e.target.value))} className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white" />
                  </label>
                  <label className="block text-xs text-slate-400">Motivo
                    <input value={adjMotivo} onChange={(e) => setAdjMotivo(e.target.value)} className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white" />
                  </label>
                </div>
                <div className="flex gap-2 justify-end">
                  <Button variant="outline" onClick={() => setAdjusting(null)} disabled={saving}>Cancelar</Button>
                  <Button onClick={handleAdjust} disabled={saving}>{saving ? 'Salvando...' : 'Salvar'}</Button>
                </div>
                <p className="text-[11px] text-slate-500 flex items-center gap-1"><Minus className="w-3 h-3" /> O ajuste vira um registro em stock_movements — a trigger do CRM atualiza o saldo e bloqueia saldo negativo.</p>
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'movimentacoes' && (
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-400 border-b border-slate-800">
                <th className="px-4 py-3">Data</th>
                <th className="px-4 py-3">Produto</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Qtd.</th>
                <th className="px-4 py-3">Saldo após</th>
                <th className="px-4 py-3">Motivo</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id} className="border-b border-slate-800/60 text-slate-200">
                  <td className="px-4 py-2.5 text-xs">{new Date(m.created_at).toLocaleString('pt-BR')}</td>
                  <td className="px-4 py-2.5">{productName.get(m.produto_id) ?? m.produto_id.slice(0, 8)}</td>
                  <td className="px-4 py-2.5">{m.tipo}</td>
                  <td className="px-4 py-2.5">{m.quantidade}</td>
                  <td className="px-4 py-2.5">{m.saldo_apos ?? '—'}</td>
                  <td className="px-4 py-2.5 text-slate-400">{m.motivo ?? '—'}</td>
                </tr>
              ))}
              {movements.length === 0 && !loading && (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">Nenhuma movimentação registrada.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default Products;
