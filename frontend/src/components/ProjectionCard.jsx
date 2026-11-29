import { useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import Card from './Card';
import Modal from './Modal';
import { DateField, MonthField, NumberField, PrimaryButton, TextField } from './fields';
import { STATUS } from '../lib/colors';
import { formatCurrency, formatMonthLabel, formatMonthShort } from '../lib/format';

// Simulação "e se assinarmos o carro": mostra mês a mês o saldo sem carro e
// com cada opção, sem lançar nada de verdade. Os valores do cenário ficam
// salvos só neste aparelho (é rascunho de decisão, não dado do app).

// v3: Esposa contribui 400 fixos/mês (sem gasolina) e a Sogra 600 + a
// gasolina dela, então a gasolina que sobra pra você é o total menos a
// parte da Sogra — troca a chave pra não ficar preso nos valores antigos
// salvos no aparelho.
const STORAGE_KEY = 'financas_projection_v3';

const CAR_BASE = {
  signDate: '2026-11-30',
  sograNow: 600,
  esposaLater: 400,
  sograShare: 600,
  esposaShare: 400,
  // Gasolina total 468,51 − parte da Sogra 64,38 (a Esposa paga 400 fixos,
  // sem gasolina à parte).
  selfGas: 404.13,
  loanAmount: 970,
  loanInstallment: 131.51,
  loanCount: 10,
  loanFirstPeriod: '2027-01',
  arrivalDays: 47,
  totalInstallments: 48,
};

const DEFAULT_CONFIG = {
  months: 8,
  extras: { birthdayDate: '2027-01-08', birthdayAmount: 2092, vacationMonth: '2027-02', vacationAmount: 697.33 },
  scenarios: [
    { ...CAR_BASE, name: 'Kwid Techno', monthly: 1599, firstPayment: 1599 },
    { ...CAR_BASE, name: 'Kardian Evolution', monthly: 2299, firstPayment: 2299 },
  ],
};

function loadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.scenarios)) return saved;
  } catch {
    // sem localStorage ou JSON inválido: usa o padrão
  }
  return DEFAULT_CONFIG;
}

function saveConfig(config) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // aba anônima etc: só não lembra entre visitas
  }
}

const selfMonthly = (s) => Number(s.monthly) - Number(s.sograShare) - Number(s.esposaShare) + Number(s.selfGas);
const colorFor = (v) => (v < 0 ? STATUS.critical : STATUS.good);
const monthShort = (key) => `${formatMonthShort(key)}/${key.slice(2, 4)}`;

const signed = (v) => `${v > 0 ? '+ ' : v < 0 ? '− ' : ''}${formatCurrency(Math.abs(v))}`;

function DetailLine({ label, amount }) {
  return (
    <li className="py-1.5 flex justify-between gap-3">
      <span>{label}</span>
      <span className="tabular-nums font-medium shrink-0" style={{ color: colorFor(amount) }}>
        {signed(amount)}
      </span>
    </li>
  );
}

function RowDetail({ title, row, isCurrent, onClose }) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
        1. {isCurrent ? 'Como está hoje (tela Caixa)' : 'O que já está lançado no app'}
      </p>
      <ul className="divide-y divide-black/5 dark:divide-white/10 text-sm">
        {row.baseLines.map((l, idx) => (
          <DetailLine key={idx} label={l.label} amount={l.amount} />
        ))}
      </ul>
      <div className="flex justify-between text-sm font-semibold border-t border-black/10 dark:border-white/10 pt-1.5 mb-3">
        <span>Saldo do período até aqui</span>
        <span className="tabular-nums" style={{ color: colorFor(row.base) }}>
          {formatCurrency(row.base)}
        </span>
      </div>

      <p className="text-xs font-semibold uppercase tracking-wide text-muted">2. O que ainda vai acontecer</p>
      {row.items.length === 0 && row.carriedWithdrawal === 0 ? (
        <p className="text-sm text-muted py-1">Nada além do que já está lançado.</p>
      ) : (
        <ul className="divide-y divide-black/5 dark:divide-white/10 text-sm">
          {row.items.map((i, idx) => (
            <DetailLine key={idx} label={i.label} amount={i.amount} />
          ))}
          {row.carriedWithdrawal > 0 && <DetailLine label="Repasse do saque feito no mês anterior" amount={-row.carriedWithdrawal} />}
        </ul>
      )}

      <div className="border-t border-black/10 dark:border-white/10 mt-2 pt-2 flex justify-between font-bold">
        <span>{row.result < 0 ? 'Falta no fim do período' : 'Sobra no fim do período'}</span>
        <span className="tabular-nums" style={{ color: colorFor(row.result) }}>
          {formatCurrency(row.result)}
        </span>
      </div>
      {row.withdrawal ? (
        <p className="text-xs text-muted mt-2">
          Pra cobrir a falta, o recomendado é sacar {formatCurrency(row.withdrawal.amountNeeded)} no limite do cartão em{' '}
          {row.withdrawal.installments}x (total com taxa {formatCurrency(row.withdrawal.total)}). Esse repasse aparece como saída no(s)
          mês(es) seguinte(s).
        </p>
      ) : (
        <p className="text-xs text-muted mt-2">A sobra não passa pro mês seguinte na simulação — se guardar, ela ajuda nos meses apertados.</p>
      )}
    </Modal>
  );
}

function ConfigModal({ config, onSave, onClose }) {
  const [draft, setDraft] = useState(() => JSON.parse(JSON.stringify(config)));
  const setExtra = (field) => (e) => setDraft((d) => ({ ...d, extras: { ...d.extras, [field]: e.target.value } }));
  const setScenario = (idx, field) => (e) =>
    setDraft((d) => ({ ...d, scenarios: d.scenarios.map((s, i) => (i === idx ? { ...s, [field]: e.target.value } : s)) }));

  function submit(e) {
    e.preventDefault();
    onSave(draft);
  }

  return (
    <Modal title="Ajustar a simulação" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Acontece com ou sem carro</p>
          <div className="grid grid-cols-2 gap-2">
            <DateField label="Aniversário" value={draft.extras.birthdayDate} onChange={setExtra('birthdayDate')} />
            <NumberField label="Salário extra (R$)" value={draft.extras.birthdayAmount} onChange={setExtra('birthdayAmount')} />
            <MonthField label="Mês das férias" value={draft.extras.vacationMonth} onChange={setExtra('vacationMonth')} />
            <NumberField label="1/3 de férias (R$)" value={draft.extras.vacationAmount} onChange={setExtra('vacationAmount')} />
          </div>
          <NumberField
            label="Meses na projeção"
            min="2"
            max="18"
            step="1"
            value={draft.months}
            onChange={(e) => setDraft((d) => ({ ...d, months: e.target.value }))}
          />
        </div>

        {draft.scenarios.map((s, idx) => (
          <div key={idx} className="space-y-2 rounded-xl bg-black/5 dark:bg-white/5 p-3">
            <TextField label="Carro" value={s.name} onChange={setScenario(idx, 'name')} />
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Mensalidade (R$)" value={s.monthly} onChange={setScenario(idx, 'monthly')} />
              <NumberField label="1ª parcela (R$)" value={s.firstPayment} onChange={setScenario(idx, 'firstPayment')} />
              <DateField label="Assinatura" value={s.signDate} onChange={setScenario(idx, 'signDate')} />
              <NumberField label="Dias até chegar" step="1" value={s.arrivalDays} onChange={setScenario(idx, 'arrivalDays')} />
              <NumberField label="Sogra paga agora" value={s.sograNow} onChange={setScenario(idx, 'sograNow')} />
              <NumberField label="Esposa devolve mês que vem" value={s.esposaLater} onChange={setScenario(idx, 'esposaLater')} />
              <NumberField label="Sogra por mês (sem gasolina)" value={s.sograShare} onChange={setScenario(idx, 'sograShare')} />
              <NumberField label="Esposa por mês (fixo)" value={s.esposaShare} onChange={setScenario(idx, 'esposaShare')} />
              <NumberField label="Sua gasolina/mês (total − Sogra)" value={s.selfGas} onChange={setScenario(idx, 'selfGas')} />
              <NumberField label="Nº de parcelas" step="1" value={s.totalInstallments} onChange={setScenario(idx, 'totalInstallments')} />
              <NumberField label="Saque (R$)" value={s.loanAmount} onChange={setScenario(idx, 'loanAmount')} />
              <NumberField label="Parcela do saque" value={s.loanInstallment} onChange={setScenario(idx, 'loanInstallment')} />
              <NumberField label="Vezes do saque" step="1" value={s.loanCount} onChange={setScenario(idx, 'loanCount')} />
              <MonthField label="1ª fatura do saque" value={s.loanFirstPeriod} onChange={setScenario(idx, 'loanFirstPeriod')} />
            </div>
            <p className="text-xs text-muted">
              Sua parte por mês: {formatCurrency(selfMonthly(s))} (mensalidade − Sogra − Esposa + sua gasolina)
            </p>
          </div>
        ))}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setDraft(JSON.parse(JSON.stringify(DEFAULT_CONFIG)))}
            className="flex-1 rounded-xl border border-black/10 dark:border-white/15 py-3 text-sm font-medium"
          >
            Voltar ao padrão
          </button>
          <PrimaryButton className="flex-1">Recalcular</PrimaryButton>
        </div>
      </form>
    </Modal>
  );
}

export default function ProjectionCard() {
  const showToast = useToast();
  const [config, setConfig] = useState(loadConfig);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [detail, setDetail] = useState(null);

  async function run(cfg = config) {
    setLoading(true);
    try {
      setData(await api.summary.projection(cfg));
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  function save(cfg) {
    setConfig(cfg);
    saveConfig(cfg);
    setEditing(false);
    run(cfg);
  }

  const columns = data ? [{ name: 'Sem carro', rows: data.baseline }, ...data.scenarios] : [];

  return (
    <Card
      title="Projeção: assinatura do carro"
      action={
        <button type="button" onClick={() => setEditing(true)} className="text-xs font-medium" style={{ color: '#2a78d6' }}>
          Ajustar
        </button>
      }
    >
      <p className="text-xs text-muted -mt-1 mb-3">
        Simula, mês a mês, quanto vai sobrar ou faltar no fim de cada período se ficar sem carro ou assinar cada opção. Nada aqui é
        lançado no app — é só pra decidir.
      </p>

      <details className="rounded-xl bg-black/5 dark:bg-white/5 px-3 py-2 mb-3 text-xs">
        <summary className="font-semibold cursor-pointer">O que a simulação considera</summary>
        <ul className="list-disc pl-4 mt-2 space-y-1 text-muted">
          <li>Parte do que já está lançado no app em cada período (salário, Flash, parcelas, gastos fixos, reembolsos).</li>
          <li>Nos meses futuros, desconta o resto dos tetos que ainda não foi gasto (ex: os lanches do mês).</li>
          <li>
            Salário de aniversário de {formatCurrency(Number(config.extras.birthdayAmount))} e 1/3 de férias de{' '}
            {formatCurrency(Number(config.extras.vacationAmount))} entram nas duas opções (com ou sem carro).
          </li>
          {config.scenarios.map((s) => (
            <li key={s.name}>
              <b>{s.name}</b>: 1ª parcela de {formatCurrency(Number(s.firstPayment))} na assinatura (Sogra ajuda com{' '}
              {formatCurrency(Number(s.sograNow))}, saque de {formatCurrency(Number(s.loanAmount))} em {s.loanCount}x de{' '}
              {formatCurrency(Number(s.loanInstallment))}, Esposa devolve {formatCurrency(Number(s.esposaLater))} no mês seguinte). Depois
              que o carro chega, sua parte é {formatCurrency(selfMonthly(s))}/mês (mensalidade − Sogra − Esposa + sua gasolina).
            </li>
          ))}
          <li>Sobra de um mês não passa pro seguinte. Quando falta, entra um saque no cartão (opção recomendada) e o repasse dele sai no mês seguinte.</li>
        </ul>
      </details>

      {!data && (
        <button
          type="button"
          onClick={() => run()}
          disabled={loading}
          className="w-full rounded-xl border border-black/10 dark:border-white/15 py-2.5 text-sm font-medium disabled:opacity-60"
        >
          {loading ? 'Calculando… (pode levar até 30s)' : 'Ver projeção'}
        </button>
      )}

      {data && (
        <>
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-xs text-muted">
                  <th className="text-left font-medium py-1 px-1">Período</th>
                  {columns.map((c) => (
                    <th key={c.name} className="text-right font-medium py-1 px-1">
                      {c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5 dark:divide-white/10">
                {data.months.map((m, i) => (
                  <tr key={m}>
                    <td className="py-1.5 px-1 text-xs">{monthShort(m)}</td>
                    {columns.map((c) => {
                      const row = c.rows[i];
                      return (
                        <td key={c.name} className="py-1.5 px-1 text-right">
                          <button
                            type="button"
                            onClick={() => setDetail({ title: `${c.name} — ${formatMonthLabel(m)}`, row, isCurrent: i === 0 })}
                            className="font-medium"
                            style={{ color: colorFor(row.result) }}
                          >
                            {formatCurrency(row.result)}
                            {row.withdrawal && <span className="block text-[10px] text-muted">saque {row.withdrawal.installments}x</span>}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted mt-2">
            Cada valor é quanto <span style={{ color: STATUS.good }}>sobra</span> ou <span style={{ color: STATUS.critical }}>falta</span> no
            fim daquele período (dia 11 ao dia 10). "saque 1x/2x" = vai precisar sacar no cartão pra fechar. Toque num valor pra ver a conta
            completa.
          </p>
          <button
            type="button"
            onClick={() => run()}
            disabled={loading}
            className="mt-2 text-xs font-medium disabled:opacity-60"
            style={{ color: '#2a78d6' }}
          >
            {loading ? 'Recalculando…' : 'Recalcular'}
          </button>
        </>
      )}

      {editing && <ConfigModal config={config} onSave={save} onClose={() => setEditing(false)} />}
      {detail && <RowDetail title={detail.title} row={detail.row} isCurrent={detail.isCurrent} onClose={() => setDetail(null)} />}
    </Card>
  );
}
