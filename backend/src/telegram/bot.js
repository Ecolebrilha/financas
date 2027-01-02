const crypto = require('crypto');
const prisma = require('../db');
const { createExpenseWithInstallments } = require('../utils/installments');
const { addMonths } = require('../utils/dates');
const { getCashOverview } = require('../utils/cashFlow');
const { parseMessage, norm } = require('./parse');
const { getCategoryStatus } = require('../utils/budget');
const { invoicePeriodLabelForExpense } = require('../utils/billing');

// Bot do Telegram pra lançar gasto/abatimento mandando uma mensagem.
// Só responde ao chat configurado em TELEGRAM_CHAT_ID; sem ele, só diz
// qual é o seu chat id (pra você configurar) e não lança nada.

const token = () => process.env.TELEGRAM_BOT_TOKEN;
// Segredo do webhook derivado do próprio token — o Telegram manda ele no
// header X-Telegram-Bot-Api-Secret-Token e qualquer outra origem é recusada.
const webhookSecret = () => crypto.createHash('sha256').update(`webhook:${token()}`).digest('hex').slice(0, 48);

async function tg(method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${token()}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!body.ok) console.error(`Telegram ${method} falhou:`, body.description || res.status);
  return body;
}

const brl = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ddmm = (d) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

const MONTH_NAMES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthLabel = (d) => `${MONTH_NAMES[d.getUTCMonth()]}/${d.getUTCFullYear()}`;

const HELP = [
  '<b>Gasto</b> (palavras em qualquer ordem):',
  '• <code>25,90 açaí ifood</code> → Pix, seu, hoje',
  '• <code>45 farmácia bradesco ontem</code> · <code>18 pudim flash esposa 27/11</code>',
  '• <code>40 tênis renner 3x sogra</code> → 3 parcelas de R$ 40 da Sogra',
  '• <code>75 c&amp;a parcela 6/8</code> → lança da 6ª à 8ª parcela',
  '• <code>120 tv bradesco fatura jan</code> → fatura prevista (jan, 01/2027, jan/27)',
  '• <code>90 pizza dividida sogra esposa eu</code> → divide igual',
  '• <code>90 pizza sogra 40 esposa 30 eu 20</code> → divide com valores',
  '• <code>30 estorno camisa nubank</code> → estorno',
  '• <code>71,19 figueiras pix separar</code> → ainda não paguei (vai pra Caixa)',
  '• <code>31,40 meu tudo folha</code> → descontado em folha',
  '• <code>15 lanche #pet</code> → força a categoria',
  '',
  '<b>Abatimento</b>: <code>abateu 50 sogra aluguel</code>',
  '<b>Receita</b>: <code>receita 600 brinde da confra</code>',
  '',
  'Antes de lançar, sempre mostro um resumo pra você tocar em ✅ Lançar ou ❌ Cancelar. Depois de lançado, ainda dá pra ↩️ Desfazer.',
  '',
  '<b>Comandos</b>:',
  '/saldo — quanto falta/sobra até o dia 10 (Caixa)',
  '/conta 762,06 — atualiza o saldo em conta',
  '/formas — formas de pagamento e apelidos',
].join('\n');

async function loadLists() {
  const [people, methods, categories] = await Promise.all([
    prisma.person.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.paymentMethod.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.category.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
  ]);
  return { people, methods, categories };
}

const undoKeyboard = (data) => ({ inline_keyboard: [[{ text: '↩️ Desfazer', callback_data: data }]] });
const confirmKeyboard = {
  inline_keyboard: [[{ text: '✅ Lançar', callback_data: 'ok' }, { text: '❌ Cancelar', callback_data: 'no' }]],
};
const INCOME_TYPE = { SALARY: 'Salário', BENEFIT: 'Benefício (VA/VR)', SAVINGS_YIELD: 'Rendimento', OTHER: 'Outra receita' };

// Resumo do que vai ser (ou foi) lançado — o mesmo texto aparece na
// confirmação e depois de lançar.
function describe(p) {
  if (p.kind === 'payment') {
    return [`Abatimento de <b>${escapeHtml(p.person.name)}</b> — ${brl(p.amount)}`, `${ddmm(p.date)}${p.notes ? ` · ${escapeHtml(p.notes)}` : ''}`].join('\n');
  }
  if (p.kind === 'income') {
    return [`Receita <b>${escapeHtml(p.description)}</b> — ${brl(p.amount)}`, `${INCOME_TYPE[p.type] || p.type} · ${ddmm(p.date)}`].join('\n');
  }
  const count = p.installments ? p.installments - p.installmentStart + 1 : 1;
  const head = `<b>${escapeHtml(p.description)}</b> — ${p.isRefund ? 'estorno ' : ''}${brl(p.total)}`;
  const lines = [p.installments ? `${head} por parcela` : head];
  if (p.installments) {
    lines.push(
      p.installmentStart > 1
        ? `Parcelas ${p.installmentStart} a ${p.installments} de ${p.installments} (${count} lançamentos, total ${brl(p.total * count)})`
        : `${p.installments}x (total ${brl(p.total * p.installments)})`,
    );
  }
  if (p.isSplit) {
    lines.push(`Dividida: ${p.shares.map((s) => `${escapeHtml(s.person.name)} ${brl(s.amount)}`).join(' · ')}`);
  }
  const who = p.isSplit ? '' : ` · ${escapeHtml(p.shares[0].person.name)}`;
  lines.push(`${escapeHtml(p.method.name)}${who} · ${escapeHtml(p.category.name)} · compra ${ddmm(p.date)}`);
  const extras = [];
  if (p.billingMonth) extras.push(`fatura de ${monthLabel(p.billingMonth)}`);
  if (p.unpaid) extras.push('separado na Caixa (ainda não pago)');
  if (p.payroll) extras.push('descontado em folha (fora dos totais)');
  if (extras.length) lines.push(extras.join(' · '));
  return lines.join('\n');
}

// Etiqueta nas observações ligada à mensagem original: o "Desfazer" apaga
// tudo que ela criou (todas as pessoas e parcelas), e tocar "Lançar" duas
// vezes não lança em dobro.
const tagFor = (messageId) => `[tg:${messageId}]`;

async function launchExpense(p, messageId) {
  const tag = tagFor(messageId);
  if (await prisma.expense.count({ where: { notes: { contains: tag } } })) return `ub:${messageId}`;
  // Fatura prevista informada vale; senão, mesma regra do POST /expenses
  // pra cartão que vence 1 mês depois da compra (ex: Renner).
  const billingDate = p.billingMonth || (p.method.dueDateFollowsPurchase ? addMonths(p.date, 1) : null);
  for (const share of p.shares) {
    const isSelf = share.person.isSelf;
    await createExpenseWithInstallments({
      description: p.description,
      amount: p.isRefund ? -share.amount : share.amount,
      date: p.date,
      billingDate,
      personId: share.person.id,
      paymentMethodId: p.method.id,
      categoryId: p.category.id,
      notes: `Lançado pelo Telegram ${tag}`,
      unpaid: isSelf && p.unpaid,
      payrollDeducted: isSelf && p.payroll,
      installmentNumber: p.installments ? p.installmentStart : null,
      installmentTotal: p.installments,
      generateFuture: !!p.installments,
    });
  }
  return `ub:${messageId}`;
}

async function launchIncome(p, messageId) {
  const tag = tagFor(messageId);
  const existing = await prisma.income.findFirst({ where: { notes: { contains: tag } } });
  if (existing) return `ui:${existing.id}`;
  const income = await prisma.income.create({
    data: { description: p.description, amount: p.amount, date: p.date, type: p.type, personId: p.person?.id || null, notes: `Lançado pelo Telegram ${tag}` },
  });
  return `ui:${income.id}`;
}

async function launchPayment(p) {
  const payment = await prisma.payment.create({
    data: { personId: p.person.id, amount: p.amount, date: p.date, notes: p.notes, selfCovers: true },
  });
  return `up:${payment.id}`;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function handleCommand(chatId, text) {
  const [cmd, ...args] = text.trim().split(/\s+/);
  const name = norm(cmd.split('@')[0]);
  if (name === '/start' || name === '/ajuda' || name === '/help') {
    return tg('sendMessage', { chat_id: chatId, text: HELP, parse_mode: 'HTML' });
  }
  if (name === '/saldo') {
    const cash = await getCashOverview();
    const final = cash.result.finalWithOthers;
    const lines = [
      `${final < 0 ? '🔴 Vai faltar' : '🟢 Vai sobrar'} <b>${brl(Math.abs(final))}</b> até ${ddmm(new Date(cash.period.end))}`,
      `Em conta ${brl(cash.account.balance)} · Flash sacável ${brl(cash.flash.netWithdrawable)}`,
      `Entra ${brl(cash.incoming.incomesTotal + cash.incoming.others.pending)} · Sai ${brl(cash.outgoing.total)}`,
    ];
    if (cash.withdrawal) {
      const opt = cash.withdrawal.options[cash.withdrawal.recommended];
      lines.push(`Saque recomendado: ${opt.installments}x, total ${brl(opt.total)}`);
    }
    return tg('sendMessage', { chat_id: chatId, text: lines.join('\n'), parse_mode: 'HTML' });
  }
  if (name === '/conta') {
    const value = args[0] ? Number(args[0].replace(/^r\$/i, '').replace(/\./g, '').replace(',', '.')) : NaN;
    if (!Number.isFinite(value)) {
      return tg('sendMessage', { chat_id: chatId, text: 'Use assim: /conta 762,06' });
    }
    await prisma.cashPosition.upsert({
      where: { id: 'main' },
      update: { accountBalance: Math.round(value * 100) / 100 },
      create: { id: 'main', accountBalance: Math.round(value * 100) / 100 },
    });
    return tg('sendMessage', { chat_id: chatId, text: `✅ Saldo em conta: ${brl(value)}` });
  }
  if (name === '/formas') {
    const { methods } = await loadLists();
    return tg('sendMessage', {
      chat_id: chatId,
      text: `Formas de pagamento:\n${methods.map((m) => `• ${m.name}`).join('\n')}\n\nApelidos: pix, flash/va/vr, bradesco, nubank/nu, picpay, koin, americanas, riachuelo, renner, c&a/cea, biscuit, atacarejo, studio, avenida, tio. Sem nenhum, vai como Pix.`,
    });
  }
  return tg('sendMessage', { chat_id: chatId, text: 'Comando desconhecido. Mande /ajuda.' });
}

async function handleUndo(query) {
  const [kind, id] = query.data.split(':');
  let ok = false;
  try {
    if (kind === 'ue') ok = !!(await prisma.expense.delete({ where: { id } }));
    if (kind === 'ug') ok = (await prisma.expense.deleteMany({ where: { installmentGroupId: id } })).count > 0;
    if (kind === 'up') ok = !!(await prisma.payment.delete({ where: { id } }));
    if (kind === 'ui') ok = !!(await prisma.income.delete({ where: { id } }));
    if (kind === 'ub') ok = (await prisma.expense.deleteMany({ where: { notes: { contains: tagFor(id) } } })).count > 0;
  } catch {
    ok = false;
  }
  await tg('answerCallbackQuery', { callback_query_id: query.id, text: ok ? 'Desfeito' : 'Já tinha sido apagado' });
  if (query.message) {
    await tg('editMessageText', {
      chat_id: query.message.chat.id,
      message_id: query.message.message_id,
      text: `${ok ? '↩️ Desfeito' : '↩️ Já tinha sido apagado'}\n${query.message.text.replace(/^✅ Lançado\s*/, '')}`,
    });
  }
}

// Depois de lançar um gasto seu do dia a dia, mostra como ficou o teto
// da categoria naquele período.
async function budgetStatusLine(p) {
  if (p.kind !== 'expense' || p.installments || p.payroll || !p.shares.some((s) => s.person.isSelf)) return null;
  const billingDate = p.billingMonth || (p.method.dueDateFollowsPurchase ? addMonths(p.date, 1) : null);
  const month = invoicePeriodLabelForExpense({ date: p.date, billingDate, paymentMethod: p.method });
  const status = await getCategoryStatus(p.category.id, month);
  if (!status) return null;
  const left = Math.round((status.limit - status.spent) * 100) / 100;
  const icon = left < 0 ? '🔴' : status.limit > 0 && status.spent / status.limit >= 0.85 ? '🟡' : '🟢';
  return `${icon} Teto ${escapeHtml(p.category.name)}: ${brl(status.spent)} de ${brl(status.limit)} — ${left < 0 ? `passou ${brl(-left)}` : `restam ${brl(left)}`}`;
}

const launching = new Set();

async function handleConfirm(query) {
  const chatId = query.message.chat.id;
  const messageId = query.message.message_id;
  const edit = (text, extra = {}) => tg('editMessageText', { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML', ...extra });

  if (query.data === 'no') {
    await tg('answerCallbackQuery', { callback_query_id: query.id, text: 'Cancelado' });
    return edit(`❌ Cancelado — nada foi lançado.\n<s>${escapeHtml(query.message.text.replace(/^📝.*\n/, ''))}</s>`);
  }

  // A confirmação é uma resposta à sua mensagem: relê ela (com a data em
  // que você mandou, pra "hoje"/"ontem" não mudarem) em vez de guardar
  // rascunho em memória — funciona mesmo se o servidor tiver reiniciado.
  const original = query.message.reply_to_message;
  if (!original?.text) {
    await tg('answerCallbackQuery', { callback_query_id: query.id, text: 'Não achei a mensagem original' });
    return edit('⚠️ Não achei a mensagem original. Mande de novo.');
  }
  if (launching.has(original.message_id)) {
    return tg('answerCallbackQuery', { callback_query_id: query.id, text: 'Já está lançando…' });
  }
  launching.add(original.message_id);
  try {
    await tg('answerCallbackQuery', { callback_query_id: query.id, text: 'Lançando…' });
    const parsed = parseMessage(original.text, { ...(await loadLists()), now: new Date(original.date * 1000) });
    if (parsed.kind === 'error') return edit(`🤔 ${escapeHtml(parsed.error)}`);
    const launch = { payment: launchPayment, income: launchIncome, expense: launchExpense }[parsed.kind];
    const undo = await launch(parsed, original.message_id);
    const budgetLine = await budgetStatusLine(parsed).catch(() => null);
    return edit(`✅ Lançado\n${describe(parsed)}${budgetLine ? `\n${budgetLine}` : ''}`, { reply_markup: undoKeyboard(undo) });
  } finally {
    launching.delete(original.message_id);
  }
}

async function handleUpdate(update) {
  const allowed = process.env.TELEGRAM_CHAT_ID;

  if (update.callback_query) {
    const q = update.callback_query;
    if (!allowed || String(q.message?.chat.id) !== String(allowed)) return;
    if (q.data === 'ok' || q.data === 'no') return handleConfirm(q);
    return handleUndo(q);
  }

  const msg = update.message;
  if (!msg || !msg.text) return;
  const chatId = msg.chat.id;

  if (!allowed) {
    return tg('sendMessage', {
      chat_id: chatId,
      text: `Seu chat ID é ${chatId}. Coloque esse número na variável TELEGRAM_CHAT_ID no Render pra liberar os lançamentos.`,
    });
  }
  if (String(chatId) !== String(allowed)) return;

  if (msg.text.startsWith('/') && !/^\/(abat|receita)/i.test(msg.text)) return handleCommand(chatId, msg.text);

  const parsed = parseMessage(msg.text, await loadLists());
  if (parsed.kind === 'error') {
    return tg('sendMessage', { chat_id: chatId, text: `🤔 ${parsed.error}\nMande /ajuda pra ver exemplos.` });
  }
  // Nada é lançado sem confirmar: mostra o resumo e espera o "Lançar".
  return tg('sendMessage', {
    chat_id: chatId,
    text: `📝 <b>Confere antes de lançar:</b>\n${describe(parsed)}`,
    parse_mode: 'HTML',
    reply_to_message_id: msg.message_id,
    reply_markup: confirmKeyboard,
  });
}

// Express handler do webhook. Responde 200 sempre (senão o Telegram fica
// reenviando a mesma mensagem), mesmo se der erro ao processar.
async function webhook(req, res) {
  if (!token() || req.get('X-Telegram-Bot-Api-Secret-Token') !== webhookSecret()) {
    return res.status(401).end();
  }
  try {
    await handleUpdate(req.body || {});
  } catch (e) {
    console.error('Erro no bot do Telegram:', e);
    const chatId = req.body?.message?.chat?.id;
    if (chatId && String(chatId) === String(process.env.TELEGRAM_CHAT_ID)) {
      await tg('sendMessage', { chat_id: chatId, text: '⚠️ Deu erro ao lançar. Tente de novo ou lance pelo app.' }).catch(() => {});
    }
  }
  res.json({ ok: true });
}

// Registra o webhook no Telegram ao subir o servidor no Render (que já
// fornece RENDER_EXTERNAL_URL). Local, sem essas variáveis, não faz nada.
async function registerWebhook() {
  const base = process.env.TELEGRAM_WEBHOOK_BASE_URL || process.env.RENDER_EXTERNAL_URL;
  if (!token() || !base) return;
  const url = `${base.replace(/\/$/, '')}/api/telegram/webhook`;
  const r = await tg('setWebhook', {
    url,
    secret_token: webhookSecret(),
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: false,
  });
  if (r.ok) console.log(`Webhook do Telegram registrado em ${url}`);
  await tg('setMyCommands', {
    commands: [
      { command: 'saldo', description: 'Quanto falta/sobra até o dia 10' },
      { command: 'conta', description: 'Atualiza o saldo em conta (ex: /conta 762,06)' },
      { command: 'formas', description: 'Formas de pagamento e apelidos' },
      { command: 'ajuda', description: 'Exemplos de como lançar' },
    ],
  });
}

module.exports = { webhook, registerWebhook };
