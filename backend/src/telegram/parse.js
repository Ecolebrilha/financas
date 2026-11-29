// Interpreta uma mensagem curta do Telegram ("25,90 açaí ifood pix",
// "120 tênis renner 3x sogra", "abateu 50 sogra aluguel") e devolve o que
// precisa ser lançado. Não fala com o banco: recebe as listas de pessoas,
// formas de pagamento e categorias e só decide os ids — fácil de testar.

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
  { words: ['americanas'], match: 'americanas', drop: false },
  { words: ['riachuelo', 'riachu'], match: 'riachuelo', drop: false },
  { words: ['renner'], match: 'renner', drop: false },
  { words: ['c&a', 'cea'], match: 'c&a', drop: false },
  { words: ['biscuit', 'lebiscuit'], match: 'biscuit', drop: false },
  { words: ['atacarejo'], match: 'atacarejo', drop: false },
  { words: ['studio', 'studioz'], match: 'studio', drop: false },
  { words: ['tio'], match: 'tio', drop: true },
];

const PERSON_ALIASES = { amor: 'esposa', mulher: 'esposa', eu: '__self__' };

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
      'sorvete', 'almoco', 'jantar', 'cafe', 'restaurante', '99food', 'agua', 'suco', 'comida', 'brigadeiro', 'pao ', 'pudim', 'doce', 'bolo', 'salgado'],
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

const FILLER_BEFORE_PERSON = new Set(['pra', 'para', 'p/', 'pro', 'da', 'do', 'de']);
const FILLER_BEFORE_METHOD = new Set(['no', 'na', 'pelo', 'pela', 'via', 'cartao', 'com', 'do', 'da', 'de']);

function parseAmount(token) {
  const t = token.replace(/^r\$/i, '');
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(t)) return null;
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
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
  const m = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (!m) return null;
  let year = m[3] ? Number(m[3]) : today.getUTCFullYear();
  if (year < 100) year += 2000;
  const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[1])));
  if (Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(m[1])) return null;
  // "05/01" digitado em dezembro sem ano é do ano que vem? Não — lançamento
  // costuma ser de algo que já aconteceu, então sem ano é sempre o passado
  // mais próximo.
  if (!m[3] && d > today) d.setUTCFullYear(year - 1);
  return d;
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

// kind: 'expense' | 'payment' | 'error'
function parseMessage(text, { people, methods, categories, now = new Date() }) {
  const today = localToday(now);
  const raw = String(text || '').trim();
  const tokens = raw.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { kind: 'error', error: 'Mensagem vazia.' };

  const self = people.find((p) => p.isSelf);
  const isPayment = /^\/?abat/i.test(norm(tokens[0]));
  if (isPayment) tokens.shift();

  let amount = null;
  let installments = null;
  let date = today;
  let isRefund = false;
  let method = null;
  let person = null;
  let explicitCategory = null;
  const keep = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const t = norm(token);

    if (amount === null) {
      const a = parseAmount(token);
      if (a !== null) {
        amount = a;
        continue;
      }
    }
    const inst = t.match(/^(\d{1,2})x$/);
    if (inst && Number(inst[1]) >= 2) {
      installments = Number(inst[1]);
      continue;
    }
    const d = parseDateToken(token, today);
    if (d) {
      date = d;
      continue;
    }
    if (t === 'estorno') {
      isRefund = true;
      continue;
    }
    if (t.startsWith('#') && t.length > 1) {
      explicitCategory = t.slice(1);
      continue;
    }
    const personKey = PERSON_ALIASES[t] || t;
    const p = personKey === '__self__' ? self : people.find((x) => norm(x.name) === personKey);
    if (p) {
      person = p;
      if (keep.length && FILLER_BEFORE_PERSON.has(norm(keep[keep.length - 1]))) keep.pop();
      continue;
    }
    const alias = METHOD_ALIASES.find((a) => a.words.includes(t));
    if (alias && !isPayment) {
      const m = findMethod(methods, alias.match);
      if (m) {
        method = m;
        if (alias.drop) {
          while (keep.length && FILLER_BEFORE_METHOD.has(norm(keep[keep.length - 1]))) keep.pop();
          continue;
        }
      }
    }
    keep.push(token);
  }

  if (amount === null) return { kind: 'error', error: 'Não achei o valor. Ex: "25,90 açaí ifood pix".' };
  const description = keep.join(' ').trim();

  if (isPayment) {
    if (!person || person.isSelf) {
      return { kind: 'error', error: 'Abatimento precisa dizer de quem é. Ex: "abateu 50 sogra aluguel".' };
    }
    return { kind: 'payment', amount, date, person, notes: description || null };
  }

  if (!description) return { kind: 'error', error: 'Faltou a descrição. Ex: "25,90 açaí ifood pix".' };
  if (!method) method = findMethod(methods, 'pix') || methods[0];
  if (installments && method.type !== 'CREDIT_CARD') installments = null;

  return {
    kind: 'expense',
    amount,
    isRefund,
    date,
    description,
    person: person || self,
    method,
    category: findCategory(categories, description, explicitCategory),
    installments,
  };
}

module.exports = { parseMessage, localToday, norm };
