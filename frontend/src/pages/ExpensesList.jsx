import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import { useDeleteExpense } from '../hooks/useDeleteExpense';
import MonthPicker from '../components/MonthPicker';
import PeriodPicker from '../components/PeriodPicker';
import Modal from '../components/Modal';
import ExpenseEditForm from '../components/ExpenseEditForm';
import ExpenseRow from '../components/ExpenseRow';
import { DateField, SegmentedControl } from '../components/fields';
import { IconSearch } from '../components/icons';
import { currentMonthKey, currentPeriodLabel, formatCurrency, formatDayHeading, normalizeText, toInputDate } from '../lib/format';

const PERIOD_MODES = [
  { value: 'mes', label: 'Mês' },
  { value: 'fatura', label: 'Fatura' },
  { value: 'datas', label: 'Datas' },
];

function FilterSelect({ label, value, onChange, options }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`min-w-0 w-full rounded-full border px-3 py-2 text-sm font-medium truncate ${
        value ? 'border-blue-600 bg-blue-600 text-white' : 'border-black/10 dark:border-white/15 bg-transparent'
      }`}
    >
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

export default function ExpensesList() {
  const { people, categories, paymentMethods } = useAppData();
  const showToast = useToast();
  const deleteExpense = useDeleteExpense();

  // Filtros no endereço: o Painel abre esta tela já filtrada, e voltar ou
  // recarregar não perde a busca.
  const [params, setParams] = useSearchParams();
  const get = (key) => params.get(key) || '';
  const mode = PERIOD_MODES.some((m) => m.value === get('ver')) ? get('ver') : 'mes';
  const month = get('mes') || (mode === 'fatura' ? currentPeriodLabel() : currentMonthKey());
  const from = get('de');
  const to = get('ate');
  const personId = get('pessoa');
  const paymentMethodId = get('cartao');
  const categoryId = get('categoria');
  const search = get('busca');

  function update(changes) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  }

  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const requestRef = useRef(0);

  // Só o período vai pro servidor; pessoa, cartão, categoria e busca filtram
  // aqui mesmo, na hora, sem esperar a rede a cada letra.
  function load({ silent = false } = {}) {
    const request = ++requestRef.current;
    if (!silent) setLoading(true);
    const query = mode === 'mes' ? { month } : mode === 'fatura' ? { period: month } : { from, to };
    api.expenses
      .list(query)
      .then((rows) => request === requestRef.current && setExpenses(rows))
      .catch((e) => request === requestRef.current && showToast(e.message, 'error'))
      .finally(() => request === requestRef.current && setLoading(false));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, month, from, to]);

  const visible = useMemo(() => {
    const words = normalizeText(search).split(/\s+/).filter(Boolean);
    return expenses.filter((e) => {
      if (personId && e.personId !== personId) return false;
      if (paymentMethodId && e.paymentMethodId !== paymentMethodId) return false;
      if (categoryId && e.categoryId !== categoryId) return false;
      if (words.length === 0) return true;
      const text = normalizeText(`${e.description} ${e.notes || ''} ${e.person.name} ${e.paymentMethod.name} ${e.category.name}`);
      return words.every((w) => text.includes(w));
    });
  }, [expenses, personId, paymentMethodId, categoryId, search]);

  const days = useMemo(() => {
    const byDay = new Map();
    for (const e of visible) {
      const key = toInputDate(e.date);
      if (!byDay.has(key)) byDay.set(key, { key, items: [], total: 0 });
      const day = byDay.get(key);
      day.items.push(e);
      day.total += e.amount;
    }
    return [...byDay.values()];
  }, [visible]);

  const total = visible.reduce((s, e) => s + e.amount, 0);
  const hasFilter = !!(personId || paymentMethodId || categoryId || search);

  async function handleSave(data) {
    setSaving(true);
    try {
      await api.expenses.update(editing.id, data);
      showToast('Gasto atualizado!');
      setEditing(null);
      load({ silent: true });
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!(await deleteExpense(editing))) return;
    setEditing(null);
    load({ silent: true });
  }

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Gastos</h1>

      <SegmentedControl options={PERIOD_MODES} value={mode} onChange={(v) => update({ ver: v === 'mes' ? '' : v, mes: '', de: '', ate: '' })} />
      {mode === 'mes' && <MonthPicker month={month} onChange={(m) => update({ mes: m })} />}
      {mode === 'fatura' && <PeriodPicker month={month} onChange={(m) => update({ mes: m })} />}
      {mode === 'datas' && (
        <div className="grid grid-cols-2 gap-3">
          <DateField label="De" value={from} onChange={(e) => update({ de: e.target.value })} />
          <DateField label="Até" value={to} onChange={(e) => update({ ate: e.target.value })} />
        </div>
      )}

      <div className="relative">
        <IconSearch width={18} height={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
        <input
          type="search"
          aria-label="Buscar gasto"
          placeholder="Buscar por nome, loja, pessoa…"
          value={search}
          onChange={(e) => update({ busca: e.target.value })}
          className="w-full rounded-xl border border-black/10 dark:border-white/15 bg-white dark:bg-white/5 pl-10 pr-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-blue-400 dark:text-white"
        />
      </div>

      <div className="grid grid-cols-3 gap-2">
        <FilterSelect label="Pessoa" value={personId} onChange={(v) => update({ pessoa: v })} options={people.filter((p) => p.active || p.id === personId)} />
        <FilterSelect
          label="Pago com"
          value={paymentMethodId}
          onChange={(v) => update({ cartao: v })}
          options={paymentMethods.filter((p) => p.active || p.id === paymentMethodId)}
        />
        <FilterSelect
          label="Categoria"
          value={categoryId}
          onChange={(v) => update({ categoria: v })}
          options={categories.filter((c) => c.active || c.id === categoryId)}
        />
      </div>

      <div className="flex items-center justify-between gap-3 px-1 py-1">
        <span className="text-sm text-muted">
          {visible.length} {visible.length === 1 ? 'gasto' : 'gastos'}
          {hasFilter && (
            <button
              type="button"
              onClick={() => update({ pessoa: '', cartao: '', categoria: '', busca: '' })}
              className="ml-2 py-1 font-medium text-accent"
            >
              Limpar filtros
            </button>
          )}
        </span>
        <span className="text-lg font-bold tabular-nums">{formatCurrency(total)}</span>
      </div>

      {loading ? (
        <p className="text-muted text-center py-10">Carregando…</p>
      ) : visible.length === 0 ? (
        <p className="text-muted text-center py-10">{hasFilter ? 'Nada encontrado com esses filtros.' : 'Nenhum gasto neste período.'}</p>
      ) : (
        <div className="space-y-4">
          {days.map((d) => (
            <section key={d.key}>
              <div className="flex items-baseline justify-between px-1 mb-1.5 text-sm text-ink2 dark:text-ink2dk">
                <h2 className="font-medium">{formatDayHeading(`${d.key}T00:00:00.000Z`)}</h2>
                {d.items.length > 1 && <span className="tabular-nums">{formatCurrency(d.total)}</span>}
              </div>
              <ul className="bg-surface dark:bg-surfacedk rounded-2xl border border-black/5 dark:border-white/10 px-3 divide-y divide-black/5 dark:divide-white/10">
                {d.items.map((e) => (
                  <ExpenseRow key={e.id} expense={e} onClick={() => setEditing(e)} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {editing && (
        <Modal title="Editar gasto" onClose={() => setEditing(null)}>
          <ExpenseEditForm expense={editing} onSave={handleSave} onDelete={handleDelete} onCancel={() => setEditing(null)} saving={saving} />
        </Modal>
      )}
    </div>
  );
}
