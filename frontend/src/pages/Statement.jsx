import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import Card from '../components/Card';
import PeriodPicker from '../components/PeriodPicker';
import { STATUS } from '../lib/colors';
import { currentPeriodLabel, formatCurrency, formatDate, formatPeriodRange } from '../lib/format';
import { IconChevronRight } from '../components/icons';

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// Texto pronto pra colar e mandar pra pessoa (WhatsApp etc): gastos
// agrupados por cartão/forma de pagamento, cada grupo em ordem de compra
// com as parcelas e a soma do cartão; depois abatimentos e o total.
function buildStatementText(group, period) {
  const lines = [`Extrato de ${group.person.name} — ${formatPeriodRange(period.start, period.end)}`, ''];

  const installmentSuffix = (e) => (e.installmentTotal > 1 ? ` (parcela ${e.installmentNumber}/${e.installmentTotal})` : '');

  const byMethod = new Map();
  for (const e of group.items) {
    const key = e.paymentMethod?.id || 'none';
    if (!byMethod.has(key)) byMethod.set(key, { method: e.paymentMethod, items: [] });
    byMethod.get(key).items.push(e);
  }
  const methodGroups = Array.from(byMethod.values()).sort(
    (a, b) => (a.method?.sortOrder ?? 999) - (b.method?.sortOrder ?? 999) || (a.method?.name || '').localeCompare(b.method?.name || ''),
  );

  for (const { method, items } of methodGroups) {
    const sorted = items.slice().sort((a, b) => new Date(a.date) - new Date(b.date));
    const subtotal = round2(sorted.reduce((s, e) => s + e.amount, 0));
    lines.push(`*${method?.name || 'Sem forma de pagamento'}*`);
    for (const e of sorted) {
      const tags = [e.amount < 0 ? 'estorno' : null, e.settledAt ? 'já quitado' : null].filter(Boolean);
      lines.push(
        `• ${formatDate(e.date)} - ${e.description}${installmentSuffix(e)} - ${formatCurrency(e.amount)}${tags.length ? ` (${tags.join(', ')})` : ''}`,
      );
    }
    lines.push(`Total ${method?.name || 'sem forma de pagamento'}: ${formatCurrency(subtotal)}`);
    lines.push('');
  }

  const itemsTotal = round2(group.items.reduce((s, e) => s + e.amount, 0));
  lines.push(`Total dos gastos: ${formatCurrency(itemsTotal)}`);

  if (group.payments.length > 0) {
    lines.push('');
    lines.push('*Abatimentos*');
    for (const p of group.payments.slice().sort((a, b) => new Date(a.date) - new Date(b.date))) {
      lines.push(`• ${formatDate(p.date)} - ${p.notes || 'Abatimento'} - -${formatCurrency(p.amount)}`);
    }
    const paymentsTotal = round2(group.payments.reduce((s, p) => s + p.amount, 0));
    lines.push(`Total abatido: -${formatCurrency(paymentsTotal)}`);
  }

  lines.push('');
  lines.push(`*Total pendente: ${formatCurrency(group.pending)}*`);
  return lines.join('\n');
}

function copyViaTextarea(text) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

export default function Statement() {
  const { activePeople } = useAppData();
  const showToast = useToast();
  const [params, setParams] = useSearchParams();
  const month = params.get('mes') || currentPeriodLabel();
  const setMonth = (m) => setParams(m === currentPeriodLabel() ? {} : { mes: m }, { replace: true });
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);

  useEffect(() => {
    setLoading(true);
    api.summary
      .get(month)
      .then(setSummary)
      .catch((e) => showToast(e.message, 'error'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  if (loading && !summary) return <p className="text-muted text-center py-10">Carregando…</p>;
  if (!summary) return null;

  const groups = activePeople
    .map((person) => {
      const items = summary.expenses.filter((e) => e.personId === person.id);
      const normal = items.filter((e) => e.amount >= 0);
      const refunds = items.filter((e) => e.amount < 0);
      const payments = summary.payments.filter((p) => p.personId === person.id);
      // Não desconta gastos marcados como "quitado" no cartão — isso é
      // controle da fatura, separado do total que a pessoa te deve (só o
      // abatimento avulso desconta daqui, ver PersonBreakdown).
      const total = items.reduce((s, e) => s + e.amount, 0);
      const paymentsTotal = payments.reduce((s, p) => s + p.amount, 0);
      return { person, items, normal, refunds, payments, pending: round2(total - paymentsTotal) };
    })
    .filter((g) => g.items.length > 0 || g.payments.length > 0);

  async function handleCopy(group) {
    const text = buildStatementText(group, summary.period);
    // navigator.clipboard.writeText pode ficar pendurado esperando
    // permissão em vez de rejeitar (varia por navegador/contexto) —
    // corrida com um fallback via execCommand pra nunca travar o botão.
    try {
      await Promise.race([
        navigator.clipboard.writeText(text),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500)),
      ]);
      showToast(`Extrato de ${group.person.name} copiado! Já pode colar e enviar.`);
    } catch {
      if (copyViaTextarea(text)) {
        showToast(`Extrato de ${group.person.name} copiado! Já pode colar e enviar.`);
      } else {
        showToast('Não consegui copiar automaticamente — copie o texto manualmente.', 'error');
      }
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Extrato por pessoa</h1>
      <PeriodPicker month={month} onChange={setMonth} period={summary.period} />
      <p className="text-xs text-muted -mt-2">
        Toque numa pessoa pra ver os gastos dela e mandar o extrato pronto. Estornos e abatimentos já saem do total.
      </p>

      {groups.length === 0 ? (
        <p className="text-muted text-center py-10">Sem lançamentos nesse período.</p>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => {
            const isOpen = expandedId === g.person.id;
            const isCredit = g.pending < 0;
            return (
              <Card key={g.person.id}>
                <button
                  type="button"
                  className="w-full flex items-center justify-between gap-3 text-left"
                  onClick={() => setExpandedId(isOpen ? null : g.person.id)}
                >
                  <div className="min-w-0 flex items-center gap-1.5">
                    <IconChevronRight width={16} height={16} className={`shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{g.person.name}</p>
                      <p className="text-xs text-muted">{g.items.length} gasto(s)</p>
                    </div>
                  </div>
                  <span className="text-lg font-bold tabular-nums shrink-0" style={isCredit ? { color: STATUS.good } : undefined}>
                    {isCredit ? `crédito ${formatCurrency(Math.abs(g.pending))}` : formatCurrency(g.pending)}
                  </span>
                </button>

                {isOpen && (
                  <div className="mt-3 pt-3 border-t border-black/5 dark:border-white/10">
                    <ul className="divide-y divide-black/5 dark:divide-white/10 mb-3">
                      {g.items.map((e) => (
                        <li key={e.id} className="py-2 flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className={`text-sm flex items-baseline gap-1.5 min-w-0 ${e.settledAt ? 'line-through text-muted' : ''}`}>
                              <span className="truncate min-w-0">{e.description}</span>
                              {e.installmentTotal && (
                                <span className="text-xs text-muted shrink-0">
                                  ({e.installmentNumber}/{e.installmentTotal})
                                </span>
                              )}
                              {e.amount < 0 && (
                                <span className="text-[11px] font-medium shrink-0" style={{ color: STATUS.good }}>
                                  estorno
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-muted">
                              {formatDate(e.date)} · {e.paymentMethod?.name}
                            </p>
                          </div>
                          <span
                            className={`text-sm font-medium tabular-nums shrink-0 ${e.settledAt ? 'text-muted line-through' : ''}`}
                            style={e.amount < 0 ? { color: STATUS.good } : undefined}
                          >
                            {formatCurrency(e.amount)}
                          </span>
                        </li>
                      ))}
                      {g.payments.map((p) => (
                        <li key={p.id} className="py-2 flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm truncate" style={{ color: STATUS.good }}>
                              Abatimento{p.notes ? ` — ${p.notes}` : ''}
                            </p>
                            <p className="text-xs text-muted">{formatDate(p.date)}</p>
                          </div>
                          <span className="text-sm font-medium tabular-nums shrink-0" style={{ color: STATUS.good }}>
                            -{formatCurrency(p.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="flex gap-2">
                      <a
                        href={`https://wa.me/?text=${encodeURIComponent(buildStatementText(g, summary.period))}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex-1 rounded-xl bg-blue-600 text-white text-center font-semibold py-3 text-sm"
                      >
                        Mandar no WhatsApp
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopy(g)}
                        className="flex-1 rounded-xl border border-black/10 dark:border-white/15 py-3 text-sm font-medium"
                      >
                        Copiar texto
                      </button>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
