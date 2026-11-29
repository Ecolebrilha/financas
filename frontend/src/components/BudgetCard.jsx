import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import Card from './Card';
import Modal from './Modal';
import { NumberField, PrimaryButton, TextField } from './fields';
import { STATUS } from '../lib/colors';
import { formatCurrency, formatDate } from '../lib/format';

// Teto de gastos do período: quanto você já gastou em cada categoria
// (fixos recorrentes + dia a dia) contra o limite. Parcelas não entram no
// teto — são compromisso já firmado — mas aparecem na conta de quanto
// sobra da renda.

function statusColor(spent, limit) {
  if (limit === null) return undefined;
  if (spent > limit) return STATUS.critical;
  if (limit > 0 && spent / limit >= 0.85) return STATUS.warning;
  return STATUS.good;
}

function ItemsList({ items }) {
  if (items.length === 0) return <p className="text-sm text-muted py-1">Nada lançado ainda.</p>;
  return (
    <ul className="divide-y divide-black/5 dark:divide-white/10">
      {items.map((i) => (
        <li key={i.id} className="py-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm">
              {i.fixed && (
                <span className="text-[10px] font-semibold uppercase mr-1 px-1 rounded bg-black/10 dark:bg-white/10">fixo</span>
              )}
              {i.description}
              {i.installmentTotal > 1 && <span className="text-xs text-muted"> ({i.installmentNumber}/{i.installmentTotal})</span>}
            </p>
            <p className="text-xs text-muted">
              {formatDate(i.date)} · {i.paymentMethod}
            </p>
          </div>
          <span className="text-sm font-medium tabular-nums shrink-0">{formatCurrency(i.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

function EditModal({ categories, onClose, onSaved }) {
  const showToast = useToast();
  const [draft, setDraft] = useState(() =>
    Object.fromEntries(categories.map((c) => [c.categoryId, { limit: c.limit ?? '', notes: c.notes ?? '' }])),
  );
  const [saving, setSaving] = useState(false);
  const total = Object.values(draft).reduce((s, d) => s + (d.limit === '' ? 0 : Number(d.limit) || 0), 0);

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      for (const c of categories) {
        const d = draft[c.categoryId];
        const changed = String(d.limit) !== String(c.limit ?? '') || (d.notes || '') !== (c.notes || '');
        if (changed) await api.budgets.set(c.categoryId, { monthlyLimit: d.limit === '' ? null : Number(d.limit), notes: d.notes });
      }
      showToast('Tetos salvos!');
      onSaved();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Tetos por categoria" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-xs text-muted">
          Deixe em branco pra categoria ficar sem teto. O teto cobre os gastos fixos da categoria + o dia a dia. A média é dos 3 períodos
          anteriores (sem parcelas).
        </p>
        {categories.map((c) => (
          <div key={c.categoryId} className="rounded-xl bg-black/5 dark:bg-white/5 p-2.5 space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm font-medium">
                {c.icon} {c.name}
              </p>
              <span className="text-xs text-muted">média {formatCurrency(c.average)}</span>
            </div>
            <div className="grid grid-cols-[110px_1fr] gap-2">
              <NumberField
                label="Teto (R$)"
                min="0"
                value={draft[c.categoryId].limit}
                onChange={(e) => setDraft((d) => ({ ...d, [c.categoryId]: { ...d[c.categoryId], limit: e.target.value } }))}
              />
              <TextField
                label="O que cobre"
                value={draft[c.categoryId].notes}
                onChange={(e) => setDraft((d) => ({ ...d, [c.categoryId]: { ...d[c.categoryId], notes: e.target.value } }))}
              />
            </div>
          </div>
        ))}
        <p className="text-sm font-semibold text-right">Total dos tetos: {formatCurrency(total)}</p>
        <PrimaryButton className="w-full" disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar tetos'}
        </PrimaryButton>
      </form>
    </Modal>
  );
}

export default function BudgetCard({ month, refreshKey, categories: allCategories }) {
  const showToast = useToast();
  const [data, setData] = useState(null);
  const [detail, setDetail] = useState(null);
  const [editing, setEditing] = useState(false);

  function load() {
    api.budgets
      .get(month)
      .then(setData)
      .catch((e) => showToast(e.message, 'error'));
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [month, refreshKey]);

  if (!data) {
    return (
      <Card title="Teto de gastos">
        <p className="text-sm text-muted">Carregando…</p>
      </Card>
    );
  }

  const budgeted = data.categories.filter((c) => c.limit !== null);
  const unbudgeted = data.categories.filter((c) => c.limit === null && c.spent !== 0);
  const overallPct = data.totals.limits > 0 ? Math.min((data.totals.spentInBudgets / data.totals.limits) * 100, 100) : 0;
  const overallColor = statusColor(data.totals.spentInBudgets, data.totals.limits);

  // Pro editor: todas as categorias ativas, mesmo as sem gasto nem teto.
  const editable = (allCategories || [])
    .filter((c) => c.active !== false)
    .map((c) => data.categories.find((r) => r.categoryId === c.id) || { categoryId: c.id, name: c.name, icon: c.icon, limit: null, notes: null, average: 0 });

  return (
    <Card
      title="Teto de gastos"
      action={
        <button type="button" onClick={() => setEditing(true)} className="text-xs font-medium" style={{ color: '#2a78d6' }}>
          Editar tetos
        </button>
      }
    >
      <button
        type="button"
        onClick={() => setDetail('plan')}
        className="w-full text-left rounded-xl bg-black/5 dark:bg-white/5 p-2.5 mb-3"
      >
        <p className="text-xs text-muted">
          Renda fixa {formatCurrency(data.income.total)} − parcelas {formatCurrency(data.commitments.installmentsTotal)} − tetos{' '}
          {formatCurrency(data.totals.limits)}
        </p>
        <p className="text-sm font-semibold" style={{ color: data.slack < 0 ? STATUS.critical : STATUS.good }}>
          {data.slack < 0 ? `Os tetos não cabem: faltam ${formatCurrency(-data.slack)}` : `Folga de ${formatCurrency(data.slack)} se usar todos os tetos`}
          <span className="text-muted font-normal"> ›</span>
        </p>
      </button>

      <div className="flex items-baseline justify-between text-sm mb-1">
        <span>Gastos nos tetos</span>
        <span className="tabular-nums">
          <b style={{ color: overallColor }}>{formatCurrency(data.totals.spentInBudgets)}</b> de {formatCurrency(data.totals.limits)}
        </span>
      </div>
      <div className="h-2.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden mb-3">
        <div className="h-full rounded-full" style={{ width: `${overallPct}%`, backgroundColor: overallColor }} />
      </div>

      <ul className="space-y-2.5">
        {budgeted.map((c) => {
          const color = statusColor(c.spent, c.limit);
          const pct = c.limit > 0 ? Math.min((c.spent / c.limit) * 100, 100) : c.spent > 0 ? 100 : 0;
          const left = c.limit - c.spent;
          return (
            <li key={c.categoryId}>
              <button type="button" onClick={() => setDetail(c)} className="w-full text-left">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate">
                    {c.icon} {c.name}
                  </span>
                  <span className="tabular-nums shrink-0 text-xs">
                    <b style={{ color }}>{formatCurrency(c.spent)}</b> / {formatCurrency(c.limit)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden mt-1">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
                </div>
                <p className="text-[11px] mt-0.5" style={{ color: left < 0 ? STATUS.critical : undefined }}>
                  <span className={left < 0 ? '' : 'text-muted'}>
                    {left < 0 ? `passou ${formatCurrency(-left)}` : `restam ${formatCurrency(left)}`}
                  </span>
                  {c.fixedSpent > 0 && <span className="text-muted"> · fixos {formatCurrency(c.fixedSpent)}</span>}
                </p>
              </button>
            </li>
          );
        })}
      </ul>

      {unbudgeted.length > 0 && (
        <p className="text-xs text-muted mt-3 pt-2 border-t border-black/5 dark:border-white/10">
          Sem teto: {unbudgeted.map((c) => `${c.name} ${formatCurrency(c.spent)}`).join(' · ')}
        </p>
      )}

      {detail === 'plan' && (
        <Modal title="Plano do período" onClose={() => setDetail(null)}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Renda fixa — {formatCurrency(data.income.total)}</p>
          <ul className="mb-3">
            {data.income.items.map((i) => (
              <li key={i.id} className="py-1 flex justify-between text-sm">
                <span>{i.description}</span>
                <span className="tabular-nums">{formatCurrency(i.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Parcelas — {formatCurrency(data.commitments.installmentsTotal)}
          </p>
          <ItemsList items={data.commitments.installments} />
          <p className="text-xs font-semibold uppercase tracking-wide text-muted mt-3">Tetos (fixos + dia a dia) — {formatCurrency(data.totals.limits)}</p>
          <ul>
            {budgeted.map((c) => (
              <li key={c.categoryId} className="py-1 flex justify-between gap-3 text-sm">
                <span>
                  {c.name}
                  {c.notes && <span className="block text-xs text-muted">{c.notes}</span>}
                </span>
                <span className="tabular-nums">{formatCurrency(c.limit)}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-black/5 dark:border-white/10 mt-2 pt-2 flex justify-between font-bold">
            <span>{data.slack < 0 ? 'Faltam' : 'Folga'}</span>
            <span className="tabular-nums" style={{ color: data.slack < 0 ? STATUS.critical : STATUS.good }}>
              {formatCurrency(data.slack)}
            </span>
          </div>
        </Modal>
      )}

      {detail && detail !== 'plan' && (
        <Modal title={`${detail.icon || ''} ${detail.name}`} onClose={() => setDetail(null)}>
          <p className="text-sm">
            <b style={{ color: statusColor(detail.spent, detail.limit) }}>{formatCurrency(detail.spent)}</b> de {formatCurrency(detail.limit)} ·
            média {formatCurrency(detail.average)}
          </p>
          {detail.notes && <p className="text-xs text-muted mb-2">{detail.notes}</p>}
          <ItemsList items={detail.items} />
        </Modal>
      )}

      {editing && (
        <EditModal
          categories={editable}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            load();
          }}
        />
      )}
    </Card>
  );
}
