import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import Card from './Card';
import Modal from './Modal';
import { NumberField, PrimaryButton, TextField } from './fields';
import { STATUS } from '../lib/colors';
import { formatCurrency, formatDate } from '../lib/format';

// Teto de gastos do período: quanto você pode gastar em cada categoria.
// O teto inclui os gastos fixos daquela categoria (feira, ração,
// assinaturas…) + o dia a dia. Parcelas ficam fora do teto — são
// compromisso já firmado — mas entram na conta de como o mês fecha.

function statusColor(spent, limit) {
  if (limit === null) return undefined;
  if (spent > limit + 0.005) return STATUS.critical;
  if (limit > 0 && spent / limit >= 0.85) return STATUS.warning;
  return STATUS.good;
}

const money = (v) => formatCurrency(Math.abs(v));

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

// Uma linha da "conta do mês": rótulo + explicação curta + valor.
function MathLine({ sign, label, hint, value, onClick, strong, color }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className="w-full flex items-start justify-between gap-3 py-1.5 text-left">
      <span className="min-w-0">
        <span className={`text-sm ${strong ? 'font-semibold' : ''}`}>
          {sign && <span className="text-muted mr-1">{sign}</span>}
          {label}
          {onClick && <span className="text-muted"> ›</span>}
        </span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <span className={`text-sm tabular-nums shrink-0 ${strong ? 'font-bold' : 'font-medium'}`} style={color ? { color } : undefined}>
        {value}
      </span>
    </Tag>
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
          O teto é o máximo do mês pra categoria, já contando os gastos fixos dela (ex: Alimentação = feira 300 + lanches). Deixe em branco
          pra categoria ficar sem teto. "Média" é quanto você gastou nos 3 períodos anteriores, sem contar parcelas.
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
  const fixedTotal = budgeted.reduce((s, c) => s + c.fixedSpent, 0);
  const freeTotal = data.totals.limits - fixedTotal;
  const overallPct = data.totals.limits > 0 ? Math.min((data.totals.spentInBudgets / data.totals.limits) * 100, 100) : 0;
  const overallColor = statusColor(data.totals.spentInBudgets, data.totals.limits);
  const short = data.slack < 0;

  // Pro editor: todas as categorias ativas, mesmo as sem gasto nem teto.
  const editable = (allCategories || [])
    .filter((c) => c.active !== false)
    .map(
      (c) =>
        data.categories.find((r) => r.categoryId === c.id) || { categoryId: c.id, name: c.name, icon: c.icon, limit: null, notes: null, average: 0 },
    );

  return (
    <Card
      title="Teto de gastos"
      action={
        <button type="button" onClick={() => setEditing(true)} className="text-xs font-medium" style={{ color: '#2a78d6' }}>
          Editar tetos
        </button>
      }
    >
      <p className="text-xs text-muted -mt-1 mb-3">
        Quanto você pode gastar em cada categoria neste período. O teto já inclui os gastos fixos da categoria (feira, ração,
        assinaturas…); o que sobrar dele é o que dá pra gastar no dia a dia. Parcelas ficam fora dos tetos.
      </p>

      <div className="rounded-xl bg-black/5 dark:bg-white/5 px-3 py-2 mb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted mb-1">Como o mês fecha</p>
        <MathLine label="Renda fixa" hint="salário (adiantamento + restante) + Flash" value={money(data.income.total)} color={STATUS.good} />
        <MathLine
          sign="−"
          label="Parcelas do período"
          hint="compras parceladas e empréstimos já lançados"
          value={money(data.commitments.installmentsTotal)}
          onClick={() => setDetail('installments')}
        />
        <MathLine
          sign="−"
          label="Tetos das categorias"
          hint={`${formatCurrency(fixedTotal)} de fixos já lançados + ${formatCurrency(Math.max(freeTotal, 0))} livres pro dia a dia`}
          value={money(data.totals.limits)}
        />
        <div className="border-t border-black/10 dark:border-white/10 mt-1 pt-1">
          <MathLine
            strong
            label={short ? 'Falta' : 'Sobra'}
            value={money(data.slack)}
            color={short ? STATUS.critical : STATUS.good}
          />
        </div>
        <p className="text-xs mt-1" style={{ color: short ? STATUS.critical : undefined }}>
          <span className={short ? '' : 'text-muted'}>
            {short
              ? `Mesmo gastando só até os tetos, faltariam ${money(data.slack)} neste período — precisa de outra entrada (ex: salário de aniversário, saque) ou de cortar algum teto.`
              : `Se gastar tudo até os tetos, ainda sobram ${money(data.slack)} neste período.`}
          </span>
        </p>
      </div>

      <div className="flex items-baseline justify-between text-sm mb-1">
        <span className="font-medium">Gasto até agora nos tetos</span>
        <span className="tabular-nums">
          <b style={{ color: overallColor }}>{formatCurrency(data.totals.spentInBudgets)}</b> de {formatCurrency(data.totals.limits)}
        </span>
      </div>
      <div className="h-2.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden mb-1">
        <div className="h-full rounded-full" style={{ width: `${overallPct}%`, backgroundColor: overallColor }} />
      </div>
      <p className="text-[11px] text-muted mb-3">
        <span style={{ color: STATUS.good }}>●</span> dentro do teto · <span style={{ color: STATUS.warning }}>●</span> 85% ou mais ·{' '}
        <span style={{ color: STATUS.critical }}>●</span> passou. Toque numa categoria pra ver os lançamentos.
      </p>

      <ul className="space-y-3">
        {budgeted.map((c) => {
          const color = statusColor(c.spent, c.limit);
          const pct = c.limit > 0 ? Math.min((c.spent / c.limit) * 100, 100) : c.spent > 0 ? 100 : 0;
          const left = Math.round((c.limit - c.spent) * 100) / 100;
          const daily = Math.round((c.spent - c.fixedSpent) * 100) / 100;
          return (
            <li key={c.categoryId}>
              <button type="button" onClick={() => setDetail(c)} className="w-full text-left">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate font-medium">
                    {c.icon} {c.name}
                  </span>
                  <span className="tabular-nums shrink-0 text-xs">
                    <b style={{ color }}>{formatCurrency(c.spent)}</b> de {formatCurrency(c.limit)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden mt-1">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
                </div>
                <p className="text-[11px] mt-0.5 text-muted">
                  {c.fixedSpent > 0 && `fixos ${formatCurrency(c.fixedSpent)} · `}
                  dia a dia {formatCurrency(daily)} ·{' '}
                  <span style={{ color: left < 0 ? STATUS.critical : undefined }}>
                    {left < 0 ? `passou ${money(left)}` : `ainda pode gastar ${formatCurrency(left)}`}
                  </span>
                </p>
              </button>
            </li>
          );
        })}
      </ul>

      {unbudgeted.length > 0 && (
        <p className="text-xs text-muted mt-3 pt-2 border-t border-black/5 dark:border-white/10">
          Gastos em categorias sem teto (exceções, não entram na conta acima):{' '}
          {unbudgeted.map((c) => `${c.name} ${formatCurrency(c.spent)}`).join(' · ')}
        </p>
      )}

      {detail === 'installments' && (
        <Modal title="Parcelas do período" onClose={() => setDetail(null)}>
          <p className="text-xs text-muted mb-2">
            Compras parceladas e empréstimos que caem neste período. Não entram nos tetos porque já são compromisso firmado.
          </p>
          <ItemsList items={data.commitments.installments} />
          <div className="border-t border-black/5 dark:border-white/10 mt-2 pt-2 flex justify-between font-bold text-sm">
            <span>Total</span>
            <span className="tabular-nums">{formatCurrency(data.commitments.installmentsTotal)}</span>
          </div>
        </Modal>
      )}

      {detail && typeof detail === 'object' && (
        <Modal title={`${detail.icon || ''} ${detail.name}`} onClose={() => setDetail(null)}>
          <p className="text-sm">
            <b style={{ color: statusColor(detail.spent, detail.limit) }}>{formatCurrency(detail.spent)}</b> de {formatCurrency(detail.limit)}
          </p>
          <p className="text-xs text-muted">
            fixos {formatCurrency(detail.fixedSpent)} + dia a dia {formatCurrency(detail.spent - detail.fixedSpent)} · média dos últimos 3
            períodos {formatCurrency(detail.average)}
          </p>
          {detail.notes && <p className="text-xs text-muted mt-1 mb-2">Teto: {detail.notes}</p>}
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
