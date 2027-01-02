import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatCurrency } from '../lib/format';
import { STATUS } from '../lib/colors';
import CreditLimitDetailModal from './CreditLimitDetailModal';

// Meter "tanque de combustível": o preenchimento representa quanto ainda
// está disponível (não quanto foi usado) — um cartão/Flash saudável mostra
// uma barra verde bem cheia, dando a ideia de dinheiro livre; perto do
// limite vira aviso; e ao estourar o limite a barra fica cheia em
// vermelho (alarme forte, em vez de sumir). Inclui qualquer método de
// pagamento com limite cadastrado, não só cartão de crédito — o Flash
// entra na mesma lógica.
function meterFor(available, creditLimit) {
  if (available < 0) return { color: STATUS.critical, fillWidth: 100 };
  const percentAvailable = creditLimit > 0 ? (available / creditLimit) * 100 : 0;
  const color = percentAvailable <= 15 ? STATUS.warning : STATUS.good;
  return { color, fillWidth: Math.min(Math.max(percentAvailable, 0), 100) };
}

// Cartão sem limite no cadastro não tem medidor pra mostrar. Em vez de
// sumir do quadro, aparece aqui, e o toque abre o cadastro dele.
function MissingLimits({ cards }) {
  if (cards.length === 0) return null;
  return (
    <div className="mt-4 pt-3 border-t border-black/5 dark:border-white/10">
      <p className="text-xs text-muted mb-2">Sem limite cadastrado. Toque no cartão pra preencher:</p>
      <ul className="flex flex-wrap gap-2">
        {cards.map((pm) => (
          <li key={pm.id}>
            <Link
              to="/config/cartoes"
              state={{ editId: pm.id }}
              className="block rounded-full border border-black/10 dark:border-white/15 px-3 py-1.5 text-xs font-medium text-accent"
            >
              {pm.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function CreditLimits({ paymentMethods, onChanged }) {
  const [detailId, setDetailId] = useState(null);
  const items = paymentMethods
    .filter((pm) => pm.creditLimit != null)
    .map((pm) => {
      // effectiveCreditLimit é o limite "de verdade" pra cartão ligado a
      // uma receita fixa (ver creditLimitIncomeType no backend) — varia
      // mês a mês com o que essa receita depositou mais a sobra do período
      // anterior (creditLimitCarry); creditLimit fixo só
      // entra como fallback se ainda não tiver receita lançada.
      const limit = pm.effectiveCreditLimit ?? pm.creditLimit;
      const used = pm.usedLimit || 0;
      const available = limit - used;
      const percentUsed = limit > 0 ? (used / limit) * 100 : 0;
      return { pm, limit, used, available, percentUsed };
    })
    .sort((a, b) => b.percentUsed - a.percentUsed);
  const missing = paymentMethods.filter((pm) => pm.active && pm.type === 'CREDIT_CARD' && pm.creditLimit == null);

  if (items.length === 0) {
    return (
      <>
        <p className="text-sm text-muted py-2">Nenhum cartão com limite cadastrado ainda.</p>
        <MissingLimits cards={missing} />
      </>
    );
  }

  return (
    <>
      <ul className="space-y-3">
        {items.map(({ pm, limit, used, available }) => {
          const { color, fillWidth } = meterFor(available, limit);
          return (
            <li key={pm.id}>
              <button type="button" onClick={() => setDetailId(pm.id)} className="w-full text-left">
                <div className="flex items-center justify-between mb-1 gap-2">
                  <span className="text-sm font-medium truncate">{pm.name}</span>
                  <span className="text-xs font-medium shrink-0" style={{ color }}>
                    {available < 0 ? `excedido em ${formatCurrency(Math.abs(available))}` : `disponível ${formatCurrency(available)}`}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${fillWidth}%`, backgroundColor: color }} />
                </div>
                <p className="text-xs text-muted mt-1">
                  {formatCurrency(used)} usado de {formatCurrency(limit)} — toque pra ver o que está usando
                </p>
                {pm.creditLimitCarry > 0 && (
                  <p className="text-xs text-muted">
                    {formatCurrency(limit - pm.creditLimitCarry)} deste período + {formatCurrency(pm.creditLimitCarry)} que sobrou do anterior
                  </p>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <MissingLimits cards={missing} />
      {detailId && (
        <CreditLimitDetailModal paymentMethodId={detailId} onClose={() => setDetailId(null)} onChanged={onChanged} />
      )}
    </>
  );
}
