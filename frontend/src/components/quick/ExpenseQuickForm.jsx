import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client';
import { useAppData } from '../../context/AppDataContext';
import { useToast } from '../../context/ToastContext';
import { TextField, NumberField, MoneyField, DateField, MonthField, TextAreaField, ChipPicker, PrimaryButton } from '../fields';
import PersonPicker from '../PersonPicker';
import { formatCurrency, normalizeText, todayInput } from '../../lib/format';
import { invoiceHint } from '../../lib/invoice';
import { pendingByPersonFrom } from '../../lib/pending';
import { STATUS } from '../../lib/colors';

const TYPES = [
  { value: 'unico', label: 'À vista' },
  { value: 'parcelado', label: 'Parcelado' },
  { value: 'dividida', label: 'Dividido' },
  { value: 'fixo', label: 'Todo mês' },
  { value: 'estorno', label: 'Estorno' },
];
const INSTALLMENT_SHORTCUTS = [2, 3, 4, 5, 6, 10, 12];
const NO_SUGGESTIONS = { items: [], paymentMethodIds: [], categoryIds: [], categoryKeywords: [] };

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// Rateia o valor total igualmente entre as pessoas selecionadas, em
// centavos pra não acumular erro de ponto flutuante. Quando não divide
// exato, o(s) centavo(s) que sobra(m) vai(ão) pra quem está com o menor
// valor pendente agora (`pendingByPerson`) — assim, com o tempo, quem já
// deve menos é quem "paga" o arredondamento, e não sempre a mesma pessoa.
function splitAmount(totalAmount, people, pendingByPerson) {
  const totalCents = Math.round(totalAmount * 100);
  const n = people.length;
  if (n === 0) return [];
  const baseCents = Math.floor(totalCents / n);
  const remainder = totalCents - baseCents * n;
  const sorted = [...people].sort((a, b) => (pendingByPerson.get(a.id) ?? 0) - (pendingByPerson.get(b.id) ?? 0));
  const extraIds = new Set(sorted.slice(0, remainder).map((p) => p.id));
  return people.map((p) => ({
    person: p,
    amount: round2((baseCents + (extraIds.has(p.id) ? 1 : 0)) / 100),
  }));
}

const emptyForm = () => ({
  description: '',
  amount: '',
  date: todayInput(),
  personId: '',
  paymentMethodId: '',
  categoryId: '',
  notes: '',
  installmentNumber: '1',
  installmentTotal: '2',
  generateFutureInstallments: true,
  billingDate: '',
  unpaid: false,
});

// Põe na frente os ids mais usados; o resto fica na ordem do cadastro.
function byUsage(items, rankedIds) {
  const rank = new Map(rankedIds.map((id, i) => [id, i]));
  return [...items].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999));
}

export default function ExpenseQuickForm({ onSaved }) {
  const { activePeople, activeCategories, activePaymentMethods } = useAppData();
  const showToast = useToast();
  const [tipo, setTipo] = useState('unico');
  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [amountIsTotal, setAmountIsTotal] = useState(false);
  const [suggestions, setSuggestions] = useState(NO_SUGGESTIONS);
  // Última sugestão aplicada (pra oferecer o valor da última vez) e se a
  // pessoa já escolheu a categoria à mão (aí o app para de adivinhar).
  const [applied, setApplied] = useState(null);
  const [categoryTouched, setCategoryTouched] = useState(false);
  const amountRef = useRef(null);
  const descriptionRef = useRef(null);

  const [splitPeopleIds, setSplitPeopleIds] = useState([]);
  const [splitAmounts, setSplitAmounts] = useState({});
  const [pendingByPerson, setPendingByPerson] = useState(new Map());
  const [loadingPending, setLoadingPending] = useState(false);

  function loadSuggestions() {
    // Só acelera o preenchimento; sem isso o formulário funciona igual.
    api.expenses
      .suggestions()
      .then((s) => setSuggestions({ ...NO_SUGGESTIONS, ...s }))
      .catch(() => {});
  }
  useEffect(loadSuggestions, []);

  const methods = useMemo(() => byUsage(activePaymentMethods, suggestions.paymentMethodIds), [activePaymentMethods, suggestions]);
  const categories = useMemo(() => byUsage(activeCategories, suggestions.categoryIds), [activeCategories, suggestions]);

  // Preenche pessoa, forma de pagamento e categoria assim que os dados
  // chegam: você, e o que você mais usa. Troca o que não existe mais.
  useEffect(() => {
    setForm((f) => ({
      ...f,
      personId: activePeople.some((p) => p.id === f.personId) ? f.personId : (activePeople.find((p) => p.isSelf) || activePeople[0])?.id || '',
      paymentMethodId: activePaymentMethods.some((m) => m.id === f.paymentMethodId) ? f.paymentMethodId : methods[0]?.id || '',
      categoryId: activeCategories.some((c) => c.id === f.categoryId) ? f.categoryId : categories[0]?.id || '',
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePeople, activePaymentMethods, activeCategories]);

  // As sugestões chegam depois dos cadastros: na primeira vez, com o
  // formulário ainda intocado, troca o padrão pelo que você mais usa.
  const rankedOnce = useRef(false);
  useEffect(() => {
    if (rankedOnce.current || suggestions.items.length === 0) return;
    rankedOnce.current = true;
    if (form.description || form.amount || categoryTouched) return;
    setForm((f) => ({ ...f, paymentMethodId: methods[0]?.id || f.paymentMethodId, categoryId: categories[0]?.id || f.categoryId }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestions]);

  // Pra decidir quem recebe o centavo de arredondamento, precisa saber
  // quanto cada pessoa já está devendo agora — só busca isso quando o
  // gasto é dividido, já que o resto do formulário não precisa.
  useEffect(() => {
    if (tipo !== 'dividida') return;
    setLoadingPending(true);
    api.summary
      .get()
      .then((summary) => setPendingByPerson(pendingByPersonFrom(summary)))
      .catch((err) => showToast(err.message, 'error'))
      .finally(() => setLoadingPending(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo]);

  // Recalcula o rateio automático sempre que muda quem tá selecionado, o
  // valor total ou chega o "quem deve menos" — cada pessoa continua
  // editável depois disso, individualmente.
  useEffect(() => {
    if (tipo !== 'dividida') return;
    const selected = activePeople.filter((p) => splitPeopleIds.includes(p.id));
    const computed = splitAmount(Number(form.amount) || 0, selected, pendingByPerson);
    const next = {};
    for (const s of computed) next[s.person.id] = String(s.amount);
    setSplitAmounts(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo, splitPeopleIds, form.amount, pendingByPerson]);

  const set = (field) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [field]: value }));
  };
  const pick = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));

  // Sem ter escolhido categoria à mão, adivinha pela descrição (mesmas
  // palavras-chave do bot do Telegram).
  function guessCategory(description) {
    const text = ` ${normalizeText(description)} `;
    const hit = suggestions.categoryKeywords.find(([, words]) => words.some((w) => text.includes(w)));
    return hit && activeCategories.find((c) => normalizeText(c.name) === normalizeText(hit[0]))?.id;
  }

  function handleDescription(e) {
    const description = e.target.value;
    const stillApplied = applied && normalizeText(applied.description).trim() === normalizeText(description).trim();
    if (applied && !stillApplied) setApplied(null);
    const guess = categoryTouched || stillApplied ? null : guessCategory(description);
    setForm((f) => ({ ...f, description, categoryId: guess || f.categoryId }));
    if (!description) setCategoryTouched(false);
  }

  function applySuggestion(s) {
    setForm((f) => ({
      ...f,
      description: s.description,
      personId: activePeople.some((p) => p.id === s.personId) ? s.personId : f.personId,
      paymentMethodId: activePaymentMethods.some((m) => m.id === s.paymentMethodId) ? s.paymentMethodId : f.paymentMethodId,
      categoryId: activeCategories.some((c) => c.id === s.categoryId) ? s.categoryId : f.categoryId,
    }));
    setApplied(s);
    amountRef.current?.focus();
  }

  const typed = normalizeText(form.description).trim();
  const matches = typed
    ? suggestions.items.filter((s) => normalizeText(s.description).includes(typed) && normalizeText(s.description).trim() !== typed).slice(0, 4)
    : suggestions.items.slice(0, 8);
  const showSuggestions = matches.length > 0 && !(applied && normalizeText(applied.description).trim() === typed);

  const selectedMethod = activePaymentMethods.find((pm) => pm.id === form.paymentMethodId);
  const selectedPersonIsSelf = !!activePeople.find((p) => p.id === form.personId)?.isSelf;
  // "Ainda não paguei" (separar o dinheiro na aba Caixa) só faz sentido pra
  // gasto SEU em Pix/Débito, à vista.
  const canMarkUnpaid = tipo === 'unico' && selectedPersonIsSelf && ['PIX', 'DEBIT_CARD'].includes(selectedMethod?.type);

  const splitSum = round2(splitPeopleIds.reduce((s, id) => s + (Number(splitAmounts[id]) || 0), 0));
  const splitMatches = Math.abs(splitSum - Number(form.amount || 0)) <= 0.009;

  const installmentTotal = Number(form.installmentTotal) || 0;
  const installmentAmount =
    tipo === 'parcelado' && amountIsTotal && installmentTotal > 0 ? round2(Number(form.amount || 0) / installmentTotal) : Number(form.amount || 0);
  const isYesterday = form.date === todayInput(-1);
  const isToday = form.date === todayInput();

  function undoable(message, undo) {
    showToast(message, 'success', {
      label: 'Desfazer',
      onClick: async () => {
        try {
          await undo();
          showToast('Lançamento desfeito.');
          onSaved();
          loadSuggestions();
        } catch (e) {
          showToast(e.message, 'error');
        }
      },
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.description.trim() || !(Number(form.amount) > 0) || !form.paymentMethodId || !form.categoryId) {
      showToast('Preencha descrição, valor, forma de pagamento e categoria.', 'error');
      return;
    }
    if (tipo === 'dividida') {
      if (splitPeopleIds.length < 2) {
        showToast('Selecione pelo menos 2 pessoas pra dividir.', 'error');
        return;
      }
      if (splitPeopleIds.some((id) => !(Number(splitAmounts[id]) > 0))) {
        showToast('Todo mundo precisa de um valor maior que zero.', 'error');
        return;
      }
      if (!splitMatches) {
        showToast(
          `A soma da divisão (${formatCurrency(splitSum)}) não bate com o valor total (${formatCurrency(Number(form.amount))}).`,
          'error',
        );
        return;
      }
    } else if (!form.personId) {
      showToast('Escolha de quem é o gasto.', 'error');
      return;
    }
    if (tipo === 'parcelado') {
      const current = Number(form.installmentNumber);
      if (!(installmentTotal >= 2) || !(current >= 1) || current > installmentTotal) {
        showToast('Confira as parcelas: a atual precisa ir de 1 até o total.', 'error');
        return;
      }
      if (!(installmentAmount > 0)) {
        showToast('O valor de cada parcela precisa ser maior que zero.', 'error');
        return;
      }
    }

    setSubmitting(true);
    const description = form.description.trim();
    const common = {
      description,
      date: form.date,
      paymentMethodId: form.paymentMethodId,
      categoryId: form.categoryId,
      notes: form.notes || undefined,
      billingDate: showMore && form.billingDate ? `${form.billingDate}-01` : undefined,
    };
    try {
      if (tipo === 'dividida') {
        const splitPeople = activePeople.filter((p) => splitPeopleIds.includes(p.id));
        const created = await Promise.all(
          splitPeople.map((p) => api.expenses.create({ ...common, amount: round2(Number(splitAmounts[p.id])), personId: p.id })),
        );
        undoable(`${description} dividido entre ${splitPeople.length} pessoas`, () =>
          Promise.all(created.map((c) => api.expenses.remove(c.id))),
        );
      } else if (tipo === 'fixo') {
        const dayOfMonth = Number(form.date.split('-')[2]);
        await api.recurring.create({
          description,
          amount: Number(form.amount),
          personId: form.personId,
          paymentMethodId: form.paymentMethodId,
          categoryId: form.categoryId,
          dayOfMonth,
          startDate: form.date,
          notes: form.notes || undefined,
        });
        await api.recurring.materialize(form.date.slice(0, 7));
        showToast(`${description} vai repetir todo dia ${dayOfMonth}.`);
      } else {
        const payload = { ...common, amount: Number(form.amount), personId: form.personId };
        if (tipo === 'parcelado') {
          payload.amount = installmentAmount;
          payload.installmentNumber = Number(form.installmentNumber);
          payload.installmentTotal = installmentTotal;
          payload.generateFutureInstallments = form.generateFutureInstallments;
        }
        if (tipo === 'estorno') payload.isRefund = true;
        if (canMarkUnpaid && form.unpaid) payload.unpaid = true;
        const created = await api.expenses.create(payload);
        const rows = Array.isArray(created) ? created : [created];
        const label =
          tipo === 'estorno'
            ? `Estorno de ${formatCurrency(payload.amount)} lançado`
            : tipo === 'parcelado'
              ? `${description}: ${installmentTotal}x de ${formatCurrency(payload.amount)}`
              : `${description}, ${formatCurrency(payload.amount)}`;
        undoable(label, () => api.expenses.remove(rows[0].id, rows.length > 1 ? { scope: 'group' } : undefined));
      }
      setForm((f) => ({
        ...emptyForm(),
        personId: f.personId,
        paymentMethodId: f.paymentMethodId,
        categoryId: f.categoryId,
      }));
      setTipo('unico');
      setShowMore(false);
      setApplied(null);
      setCategoryTouched(false);
      setAmountIsTotal(false);
      setSplitPeopleIds([]);
      setSplitAmounts({});
      descriptionRef.current?.blur();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      onSaved();
      loadSuggestions();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const submitLabel = submitting
    ? 'Salvando…'
    : !(Number(form.amount) > 0)
      ? 'Lançar gasto'
      : tipo === 'parcelado'
        ? `Lançar ${installmentTotal}x de ${formatCurrency(installmentAmount)}`
        : `Lançar ${formatCurrency(Number(form.amount))}${tipo === 'fixo' ? ' todo mês' : tipo === 'estorno' ? ' de estorno' : ''}`;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <TextField
          label="O que foi?"
          placeholder="Ex: mercado, uber, netflix"
          value={form.description}
          onChange={handleDescription}
          inputRef={descriptionRef}
          autoComplete="off"
          required
        />
        {showSuggestions && (
          <div className="mt-2">
            {!typed && <p className="text-xs text-muted mb-1.5">Toque pra repetir com os mesmos dados:</p>}
            <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 no-scrollbar">
              {matches.map((s) => (
                <button
                  key={s.description}
                  type="button"
                  onClick={() => applySuggestion(s)}
                  className="shrink-0 rounded-full bg-black/5 dark:bg-white/10 px-3 py-2 text-sm"
                >
                  {activePeople.find((p) => p.id === s.personId)?.icon} {s.description}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div>
        <MoneyField
          big
          label={tipo === 'dividida' ? 'Valor total' : tipo === 'parcelado' ? (amountIsTotal ? 'Valor total da compra' : 'Valor de cada parcela') : 'Valor'}
          min="0.01"
          value={form.amount}
          onChange={set('amount')}
          inputRef={amountRef}
          required
        />
        {applied && !form.amount && (
          <button type="button" onClick={() => pick('amount')(String(applied.lastAmount))} className="mt-1.5 text-sm font-medium text-accent">
            Igual à última vez: {formatCurrency(applied.lastAmount)}
          </button>
        )}
      </div>

      <ChipPicker label="Como foi" options={TYPES} value={tipo} onChange={setTipo} />

      {tipo === 'parcelado' && (
        <div className="rounded-xl bg-black/5 dark:bg-white/5 p-3 space-y-3">
          <div>
            <span className="block text-sm font-medium text-ink2 dark:text-ink2dk mb-1">Em quantas vezes</span>
            <div className="flex flex-wrap gap-2">
              {INSTALLMENT_SHORTCUTS.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={installmentTotal === n}
                  onClick={() => pick('installmentTotal')(String(n))}
                  className={`rounded-full px-3 py-2 text-sm font-medium border ${
                    installmentTotal === n ? 'bg-blue-600 border-blue-600 text-white' : 'border-black/10 dark:border-white/15'
                  }`}
                >
                  {n}x
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Total de parcelas" min="2" step="1" value={form.installmentTotal} onChange={set('installmentTotal')} />
            <NumberField label="Começa na parcela" min="1" step="1" value={form.installmentNumber} onChange={set('installmentNumber')} />
          </div>
          <label className="flex items-center gap-2 text-sm text-ink2 dark:text-ink2dk">
            <input type="checkbox" checked={amountIsTotal} onChange={(e) => setAmountIsTotal(e.target.checked)} className="h-4 w-4" />
            Digitei o valor total da compra (o app divide)
          </label>
          <label className="flex items-center gap-2 text-sm text-ink2 dark:text-ink2dk">
            <input type="checkbox" checked={form.generateFutureInstallments} onChange={set('generateFutureInstallments')} className="h-4 w-4" />
            Já lançar as próximas parcelas, mês a mês
          </label>
        </div>
      )}
      {tipo === 'fixo' && (
        <p className="text-sm text-muted">
          Vai ser lançado sozinho todo dia {form.date ? Number(form.date.split('-')[2]) : '—'}, a partir de {form.date.split('-').reverse().join('/')}.
        </p>
      )}
      {tipo === 'estorno' && (
        <p className="text-sm" style={{ color: STATUS.good }}>
          Digite o valor normal (positivo). Ele entra como crédito e desconta da fatura.
        </p>
      )}

      {tipo === 'dividida' ? (
        <PersonPicker label="Dividir entre" people={activePeople} value={splitPeopleIds} onChange={setSplitPeopleIds} multiple allowNew />
      ) : (
        <PersonPicker label="De quem é" people={activePeople} value={form.personId} onChange={pick('personId')} allowNew />
      )}

      {tipo === 'dividida' && splitPeopleIds.length >= 2 && (
        <div className="rounded-xl bg-black/5 dark:bg-white/5 p-3 text-sm space-y-2">
          {loadingPending ? (
            <p className="text-xs text-muted">Calculando rateio…</p>
          ) : (
            <>
              <p className="text-xs text-muted">Igual pra todos. Mude os valores se a divisão for diferente.</p>
              {activePeople
                .filter((p) => splitPeopleIds.includes(p.id))
                .map((p) => (
                  <div key={p.id} className="flex items-center gap-2">
                    <span className="flex-1 truncate">
                      {p.icon || '👤'} {p.name}
                    </span>
                    <div className="w-36">
                      <MoneyField
                        aria-label={`Parte de ${p.name}`}
                        value={splitAmounts[p.id] ?? ''}
                        onChange={(ev) => setSplitAmounts((prev) => ({ ...prev, [p.id]: ev.target.value }))}
                      />
                    </div>
                  </div>
                ))}
              <div
                className="flex items-center justify-between pt-2 border-t border-black/10 dark:border-white/15 text-xs font-semibold"
                style={{ color: splitMatches ? STATUS.good : STATUS.critical }}
              >
                <span>{splitMatches ? 'A soma bate com o total' : 'A soma não bate com o total'}</span>
                <span>
                  {formatCurrency(splitSum)}
                  {!splitMatches && ` (dif. ${formatCurrency(splitSum - Number(form.amount || 0))})`}
                </span>
              </div>
            </>
          )}
        </div>
      )}

      <div>
        <ChipPicker
          label="Pago com"
          options={methods.map((m) => ({ value: m.id, label: m.name.replace(/^Cartão (?=.)/, '') }))}
          value={form.paymentMethodId}
          onChange={pick('paymentMethodId')}
          visible={5}
        />
        {tipo !== 'fixo' && selectedMethod?.type === 'CREDIT_CARD' && (
          <p className="text-xs text-muted mt-1.5">{invoiceHint(selectedMethod, form.date, showMore && form.billingDate ? `${form.billingDate}-01` : '')}</p>
        )}
      </div>

      {canMarkUnpaid && (
        <label className="flex items-start gap-2 text-sm text-ink2 dark:text-ink2dk">
          <input type="checkbox" className="h-4 w-4 mt-0.5" checked={form.unpaid} onChange={set('unpaid')} />
          <span>
            Ainda não paguei
            <span className="block text-xs text-muted">O dinheiro fica separado na Caixa até você marcar como pago.</span>
          </span>
        </label>
      )}

      <ChipPicker
        label="Categoria"
        options={categories.map((c) => ({ value: c.id, label: c.name, icon: c.icon }))}
        value={form.categoryId}
        onChange={(id) => {
          setCategoryTouched(true);
          pick('categoryId')(id);
        }}
        visible={5}
      />

      <div>
        <span className="block text-sm font-medium text-ink2 dark:text-ink2dk mb-1">{tipo === 'fixo' ? 'Primeiro lançamento' : 'Quando'}</span>
        <div className="flex gap-2 items-center">
          {[
            { label: 'Hoje', active: isToday, value: todayInput() },
            { label: 'Ontem', active: isYesterday, value: todayInput(-1) },
          ].map((d) => (
            <button
              key={d.label}
              type="button"
              aria-pressed={d.active}
              onClick={() => pick('date')(d.value)}
              className={`rounded-full px-3 py-2 text-sm font-medium border ${
                d.active ? 'bg-blue-600 border-blue-600 text-white' : 'border-black/10 dark:border-white/15'
              }`}
            >
              {d.label}
            </button>
          ))}
          <div className="flex-1 min-w-0">
            <DateField aria-label="Data do gasto" value={form.date} onChange={set('date')} required />
          </div>
        </div>
      </div>

      <button type="button" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore} className="text-sm font-medium text-accent">
        {showMore ? 'Menos opções' : tipo === 'fixo' ? 'Mais opções (observação)' : 'Mais opções (observação, fatura de outro mês)'}
      </button>
      {showMore && (
        <div className="space-y-3">
          <TextAreaField label="Observação" value={form.notes} onChange={set('notes')} />
          {tipo !== 'fixo' && (
            <div>
              <MonthField label="Fatura prevista para" value={form.billingDate} onChange={set('billingDate')} />
              <p className="text-xs text-muted mt-1">
                Só se a cobrança for cair num mês bem diferente (ex: comprou hoje, mas só vem na fatura de março).
              </p>
            </div>
          )}
        </div>
      )}

      {/* Sempre à mão, acima da barra de baixo; o degradê esconde o que passa por trás. */}
      <div className="sticky bottom-0 z-10 -mx-4 px-4 pt-8 pb-[calc(5.75rem+env(safe-area-inset-bottom))] lg:pb-4 bg-gradient-to-t from-pagedk from-80% to-transparent pointer-events-none">
        <PrimaryButton disabled={submitting} className="pointer-events-auto">
          {submitLabel}
        </PrimaryButton>
      </div>
    </form>
  );
}
