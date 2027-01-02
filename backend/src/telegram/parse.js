// Interpreta uma mensagem curta do Telegram e devolve o que precisa ser
// lançado. Não fala com o banco: recebe as listas de pessoas, formas de
// pagamento e categorias e só decide os ids — fácil de testar.
//
//   25,90 açaí ifood                      gasto seu, Pix, hoje
//   40 tênis renner 3x sogra              3 parcelas de 40 da Sogra
//   75 c&a parcela 6/8                   parcelas 6 a 8
//   120 tv bradesco fatura jan            fatura prevista janeiro
//   90 pizza dividida sogra esposa eu     divide igual entre os 3
//   90 pizza sogra 40 esposa 30 eu 20     divide com valores
//   71,19 figueiras pix separar           ainda não paguei (Caixa)
//   31,40 meu tudo folha                  descontado em folha
//   30 estorno camisa nubank              estorno
//   abateu 50 sogra aluguel               abatimento
//   receita 600 brinde da confra          receita

function norm(s) {
  return String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

// Apelido → pedaço do nome da forma de pagamento. `drop` diz se a palavra
// sai da descrição (banco/meio de pagamento) ou fica (nome de loja, que
// ajuda a lembrar onde foi a compra).
const METHOD_ALIASES = [
  { words: ['pix'], match: 'pix', drop: true },
  { words: ['flash', 'va', 'vr'], match: 'flash', drop: true },
  { words: ['bradesco', 'brad'], match: 'bradesco', drop: true },
  { words: ['nubank', 'nu', 'roxinho'], match: 'nubank', drop: true },
  { words: ['picpay'], match: 'picpay', drop: true },
  { words: ['koin'], match: 'koin', drop: true },
  { words: ['americanas'], match: 'americanas', drop: false },
  { words: ['riachuelo', 'riachu'], match: 'riachuelo', drop: false },
  { words: ['renner'], match: 'renner', drop: false },
  { words: ['c&a', 'cea'], match: 'c&a', drop: false },
  { words: ['biscuit', 'lebiscuit'], match: 'biscuit', drop: false },
  { words: ['atacarejo'], match: 'atacarejo', drop: false },
  { words: ['studio', 'studioz'], match: 'studio', drop: false },
  { words: ['avenida'], match: 'avenida', drop: false },
  { words: ['tio'], match: 'tio', drop: true },
];

const PERSON_ALIASES = { amor: 'esposa', mulher: 'esposa', eu: '__self__', mim: '__self__' };

// Palavra-chave (sem acento) → categoria. A primeira que aparecer na
// descrição decide; sem nenhuma, cai em "Outros".
const CATEGORY_KEYWORDS = [
  ['Pet', ['bolinha', 'racao', 'petshop', 'pet ', 'veterinari', 'areia']],
  ['Assinatura', ['assinatura', 'netflix', 'spotify', 'youtube', 'google one', 'claude', 'prime video', 'disney']],
  ['Saúde', ['farmacia', 'drogaria', 'remedio', 'consulta', 'exame', 'medico', 'dentista', 'lente']],
  ['Transporte', ['uber', 'onibus', 'gasolina', 'combustivel', 'passagem', 'metro', 'estacionamento']],
  [
    'Alimentação',
    ['ifood', 'acai', 'lanche', 'mercado', 'feira', 'padaria', 'pizza', 'hamburguer', 'burguer', 'mcdonald', 'subway', 'picole',
      'sorvete', 'almoco', 'jantar', 'cafe', 'restaurante', '99food', 'agua', 'suco', 'comida', 'brigadeiro', 'pao ', 'pudim',
      'doce', 'bolo', 'salgado'],
  ],
  ['Vestuário', ['roupa', 'sapato', 'tenis', 'camisa', 'calca', 'sandalia', 'vestido', 'bermuda']],
  ['Beleza e Cuidados Pessoais', ['cabelo', 'corte', 'barbeir', 'salao', 'boticario', 'perfume', 'maquiagem', 'unha']],
  ['Lazer e Entretenimento', ['cinema', 'jogo', 'show', 'ingresso', 'cerveja', 'festa', 'corrida']],
  ['Moradia', ['aluguel', 'energia', 'conta de luz', 'internet', 'condominio', 'gas ']],
  ['Eletrônicos e Casa', ['tv ', 'celular', 'fone', 'carregador', 'panela', 'movel']],
  ['Presente', ['presente']],
  ['Educação', ['curso', 'livro', 'faculdade']],
  ['Empréstimo e Ajuda', ['emprestimo']],
  ['Taxas e Juros', ['juros', 'taxa', 'anuidade', 'iof']],
];

const FILLER_BEFORE_PERSON = new Set(['pra', 'para', 'p/', 'pro', 'da', 'do', 'de', 'com', 'e']);
const FILLER_BEFORE_METHOD = new Set(['no', 'na', 'pelo', 'pela', 'via', 'cartao', 'com', 'do', 'da', 'de']);
const SPLIT_WORDS = new Set(['dividida', 'dividido', 'divide', 'dividir', 'rachado', 'rachar']);
const UNPAID_WORDS = new Set(['separar', 'naopaguei']);
const PAYROLL_WORDS = new Set(['folha', 'consignado']);

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MONTH_FULL = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

function parseAmount(token) {
  const t = token.replace(/^r\$/i, '');
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(t)) return null;
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) && n > 0 ? round2(n) : null;
}

// "Hoje" no fuso de Recife (UTC-3), no formato que o resto do app usa:
// meia-noite UTC do dia local.
function localToday(now = new Date()) {
  const d = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function parseDateToken(token, today) {
  const t = norm(token);
  if (t === 'hoje') return today;
  if (t === 'ontem') return new Date(today.getTime() - 86400000);
  if (t === 'anteontem') return new Date(today.getTime() - 2 * 86400000);
  const m = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12 || day < 1) return null;
  let year = m[3] ? Number(m[3]) : today.getUTCFullYear();
  if (year < 100) year += 2000;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCDate() !== day) return null;
  if (m[3]) return d;
  // Sem ano, fica com a ocorrência mais perto de hoje: "05/12" digitado em
  // janeiro é dezembro passado; "10/12" (salário) digitado em novembro é
  // dezembro deste ano.
  const candidates = [year - 1, year, year + 1]
    .map((y) => new Date(Date.UTC(y, month - 1, day)))
    .filter((c) => c.getUTCDate() === day);
  return candidates.reduce((best, c) => (Math.abs(c - today) < Math.abs(best - today) ? c : best));
}

// Mês da fatura: "jan", "janeiro", "jan/27", "01/2027", "1/27", "2027-01".
// Sem ano, é a próxima ocorrência (fatura é a atual ou uma futura).
// Devolve o dia 1 do mês — mesma convenção da "fatura prevista" do app.
function parseBillingMonth(token, today) {
  const t = norm(token);
  let month = null;
  let year = null;
  let m = t.match(/^([a-z]+)(?:\/(\d{2}|\d{4}))?$/);
  if (m) {
    const name = m[1];
    const idx = MONTH_FULL.indexOf(name) >= 0 ? MONTH_FULL.indexOf(name) : MONTHS.indexOf(name.slice(0, 3));
    if (idx < 0 || (name.length > 3 && MONTH_FULL.indexOf(name) < 0)) return null;
    month = idx + 1;
    if (m[2]) year = Number(m[2]);
  } else if ((m = t.match(/^(\d{1,2})\/(\d{2}|\d{4})$/))) {
    month = Number(m[1]);
    year = Number(m[2]);
  } else if ((m = t.match(/^(\d{4})-(\d{1,2})$/))) {
    year = Number(m[1]);
    month = Number(m[2]);
  } else {
    return null;
  }
  if (month < 1 || month > 12) return null;
  if (year !== null && year < 100) year += 2000;
  if (year === null) {
    year = today.getUTCFullYear();
    if (month < today.getUTCMonth() + 1) year += 1;
  }
  return new Date(Date.UTC(year, month - 1, 1));
}

function findMethod(methods, match) {
  return methods.find((m) => norm(m.name).includes(match));
}

function findCategory(categories, description, explicit) {
  const byName = (name) => categories.find((c) => norm(c.name) === norm(name));
  if (explicit) {
    const hit = categories.find((c) => norm(c.name).startsWith(norm(explicit)));
    if (hit) return hit;
  }
  const text = ` ${norm(description)} `;
  for (const [name, words] of CATEGORY_KEYWORDS) {
    if (words.some((w) => text.includes(w))) {
      const hit = byName(name);
      if (hit) return hit;
    }
  }
  return byName('Outros') || categories[0];
}

function incomeType(description) {
  const t = norm(description);
  if (/salario|adiantamento|13/.test(t)) return 'SALARY';
  if (/flash|beneficio|va\b|vr\b/.test(t)) return 'BENEFIT';
  if (/rendimento|poupanca/.test(t)) return 'SAVINGS_YIELD';
  return 'OTHER';
}

// Reparte `total` entre as pessoas: quem tem valor informado fica com ele,
// o resto divide igual o que sobrar (centavos de diferença vão pros
// primeiros, pra soma bater exatamente).
function splitShares(total, entries) {
  const given = entries.filter((e) => e.value != null);
  const missing = entries.filter((e) => e.value == null);
  const givenSum = round2(given.reduce((s, e) => s + e.value, 0));
  if (missing.length === 0) {
    if (total != null && Math.abs(givenSum - total) > 0.009) {
      return { error: `A soma das partes (${givenSum.toFixed(2).replace('.', ',')}) não bate com o total (${total.toFixed(2).replace('.', ',')}).` };
    }
    return { total: givenSum, shares: entries.map((e) => ({ person: e.person, amount: e.value })) };
  }
  if (total == null) return { error: 'Faltou o valor total (ou o valor de cada pessoa).' };
  const rest = round2(total - givenSum);
  if (rest <= 0) return { error: 'As partes informadas já passam do total.' };
  const cents = Math.round(rest * 100);
  const base = Math.floor(cents / missing.length);
  let extra = cents - base * missing.length;
  const shares = entries.map((e) => {
    if (e.value != null) return { person: e.person, amount: e.value };
    const c = base + (extra > 0 ? 1 : 0);
    extra -= 1;
    return { person: e.person, amount: c / 100 };
  });
  return { total, shares };
}

// kind: 'expense' | 'payment' | 'income' | 'error'
function parseMessage(text, { people, methods, categories, now = new Date() }) {
  const today = localToday(now);
  const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { kind: 'error', error: 'Mensagem vazia.' };

  const self = people.find((p) => p.isSelf);
  const first = norm(tokens[0]).replace(/^\//, '');
  const mode = first.startsWith('abat') ? 'payment' : first === 'receita' ? 'income' : 'expense';
  if (mode !== 'expense') tokens.shift();

  let amount = null;
  let installments = null;
  let installmentStart = 1;
  let date = today;
  let billingMonth = null;
  let isRefund = false;
  let split = false;
  let unpaid = false;
  let payroll = false;
  let method = null;
  let explicitCategory = null;
  const persons = []; // { person, value }
  const keep = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const t = norm(token);
    const next = tokens[i + 1];

    // Valor logo depois de uma pessoa é a parte dela na divisão.
    const lastPerson = persons[persons.length - 1];
    if (lastPerson && lastPerson.justAdded) {
      lastPerson.justAdded = false;
      const v = parseAmount(token);
      if (v !== null && mode === 'expense') {
        lastPerson.value = v;
        continue;
      }
    }

    if (amount === null) {
      const a = parseAmount(token);
      if (a !== null) {
        amount = a;
        continue;
      }
    }
    if (mode === 'expense') {
      const inst = t.match(/^(\d{1,2})x$/);
      if (inst && Number(inst[1]) >= 2) {
        installments = Number(inst[1]);
        continue;
      }
      // "parcela 6/8" ou "p6/8" (sem o prefixo, "6/8" seria uma data).
      const viaWord = t === 'parcela' && next ? norm(next).match(/^(\d{1,2})\/(\d{1,2})$/) : null;
      const part = viaWord || t.match(/^p(\d{1,2})\/(\d{1,2})$/);
      if (part && Number(part[2]) >= 2 && Number(part[1]) >= 1 && Number(part[1]) <= Number(part[2])) {
        installmentStart = Number(part[1]);
        installments = Number(part[2]);
        if (viaWord) i += 1;
        continue;
      }
      if ((t === 'fatura' || t === 'fat') && next) {
        let bm = parseBillingMonth(next, today);
        let used = 1;
        // "fatura jan 2027"
        if (bm && /^[a-z]+$/.test(norm(next)) && tokens[i + 2] && /^\d{4}$/.test(tokens[i + 2])) {
          bm = parseBillingMonth(`${norm(next)}/${tokens[i + 2]}`, today);
          used = 2;
        }
        if (bm) {
          billingMonth = bm;
          i += used;
          continue;
        }
      }
      if (t === 'estorno') {
        isRefund = true;
        continue;
      }
      if (SPLIT_WORDS.has(t)) {
        split = true;
        continue;
      }
      if (UNPAID_WORDS.has(t)) {
        unpaid = true;
        continue;
      }
      if (PAYROLL_WORDS.has(t)) {
        payroll = true;
        continue;
      }
      if (t.startsWith('#') && t.length > 1) {
        explicitCategory = t.slice(1);
        continue;
      }
    }
    const d = parseDateToken(token, today);
    if (d) {
      date = d;
      continue;
    }
    const personKey = PERSON_ALIASES[t] || t;
    const p = personKey === '__self__' ? self : people.find((x) => norm(x.name) === personKey);
    if (p) {
      if (!persons.some((x) => x.person.id === p.id)) persons.push({ person: p, value: null, justAdded: true });
      while (keep.length && FILLER_BEFORE_PERSON.has(norm(keep[keep.length - 1]))) keep.pop();
      continue;
    }
    if (mode === 'expense') {
      const alias = METHOD_ALIASES.find((a) => a.words.includes(t));
      if (alias) {
        const m = findMethod(methods, alias.match);
        if (m) {
          method = m;
          if (alias.drop) {
            while (keep.length && FILLER_BEFORE_METHOD.has(norm(keep[keep.length - 1]))) keep.pop();
            continue;
          }
        }
      }
    }
    keep.push(token);
  }

  const description = keep.join(' ').trim();

  if (mode === 'payment') {
    const person = persons.find((x) => !x.person.isSelf)?.person;
    if (amount === null) return { kind: 'error', error: 'Não achei o valor. Ex: "abateu 50 sogra aluguel".' };
    if (!person) return { kind: 'error', error: 'Abatimento precisa dizer de quem é. Ex: "abateu 50 sogra aluguel".' };
    return { kind: 'payment', amount, date, person, notes: description || null };
  }

  if (mode === 'income') {
    if (amount === null) return { kind: 'error', error: 'Não achei o valor. Ex: "receita 600 brinde da confra".' };
    if (!description) return { kind: 'error', error: 'Faltou a descrição. Ex: "receita 600 brinde da confra".' };
    return { kind: 'income', amount, date, description, type: incomeType(description), person: persons[0]?.person || self };
  }

  if (!description) return { kind: 'error', error: 'Faltou a descrição. Ex: "25,90 açaí ifood".' };

  // Uma pessoa só com valor ("sogra 40 lanche") é só o valor do gasto.
  if (!split && persons.length === 1 && persons[0].value != null && amount === null) amount = persons[0].value;
  const isSplit = split || persons.length > 1;

  let shares;
  let total = amount;
  if (isSplit) {
    const entries = persons.map(({ person, value }) => ({ person, value }));
    if (entries.length === 0) return { kind: 'error', error: 'Dividida entre quem? Ex: "90 pizza dividida sogra esposa eu".' };
    if (entries.length === 1 && !entries[0].person.isSelf) entries.unshift({ person: self, value: null });
    const r = splitShares(amount, entries);
    if (r.error) return { kind: 'error', error: r.error };
    total = r.total;
    shares = r.shares;
  } else {
    if (amount === null) return { kind: 'error', error: 'Não achei o valor. Ex: "25,90 açaí ifood pix".' };
    shares = [{ person: persons[0]?.person || self, amount }];
  }

  if (!method) method = payroll ? findMethod(methods, 'nao especificado') || findMethod(methods, 'pix') : findMethod(methods, 'pix');
  if (!method) method = methods[0];
  if (installments && method.type !== 'CREDIT_CARD' && method.type !== 'OTHER') installments = null;
  if (!installments) installmentStart = 1;

  return {
    kind: 'expense',
    total,
    shares,
    isSplit,
    isRefund,
    date,
    billingMonth,
    description,
    method,
    category: findCategory(categories, description, explicitCategory),
    installments,
    installmentStart,
    unpaid: unpaid && ['PIX', 'DEBIT_CARD'].includes(method.type),
    payroll,
  };
}

module.exports = { parseMessage, localToday, norm, CATEGORY_KEYWORDS };
