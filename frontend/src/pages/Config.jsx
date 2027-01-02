import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { useAppData } from '../context/AppDataContext';
import { api } from '../api/client';
import Card from '../components/Card';
import EntityManager from '../components/EntityManager';
import IncomesManager from '../components/IncomesManager';
import RecurringManager from '../components/RecurringManager';
import RecurringIncomeManager from '../components/RecurringIncomeManager';
import RecurringPaymentManager from '../components/RecurringPaymentManager';
import {
  IconCard,
  IconChevronLeft,
  IconChevronRight,
  IconIncome,
  IconReceipt,
  IconRepeat,
  IconTag,
  IconTarget,
  IconTrend,
  IconUsers,
} from '../components/icons';
import { PAYMENT_TYPE_LABELS, INCOME_TYPE_LABELS } from '../lib/constants';
import { formatCurrency } from '../lib/format';

const PAYMENT_TYPE_OPTIONS = Object.entries(PAYMENT_TYPE_LABELS).map(([value, label]) => ({ value, label }));
const INCOME_TYPE_OPTIONS = Object.entries(INCOME_TYPE_LABELS).map(([value, label]) => ({ value, label }));

const MENU = [
  {
    title: 'Consultar',
    items: [
      { to: '/extrato', label: 'Extrato por pessoa', hint: 'Pra mandar a cobrança no WhatsApp', icon: IconReceipt },
      { to: '/planejamento', label: 'Planejamento', hint: 'Tetos por categoria e projeção dos próximos meses', icon: IconTarget },
      { to: '/historico', label: 'Histórico', hint: 'Gastos e receitas mês a mês', icon: IconTrend },
    ],
  },
  {
    title: 'Todo mês',
    items: [
      { to: '/config/gastos-fixos', label: 'Gastos fixos', hint: 'Assinaturas, internet, feira', icon: IconRepeat },
      { to: '/config/receitas-fixas', label: 'Receitas fixas', hint: 'Salário, Flash', icon: IconRepeat },
      { to: '/config/abatimentos-fixos', label: 'Abatimentos fixos', hint: 'Empréstimo, aluguel: descontam do que a pessoa te deve', icon: IconRepeat },
      { to: '/config/receitas', label: 'Receitas lançadas', hint: 'Ver e corrigir o que já entrou', icon: IconIncome },
    ],
  },
  {
    title: 'Cadastros',
    items: [
      { to: '/config/cartoes', label: 'Cartões e Pix', hint: 'Vencimento e limite', icon: IconCard, count: 'activePaymentMethods' },
      { to: '/config/pessoas', label: 'Pessoas', hint: 'Nome, emoji e cor', icon: IconUsers, count: 'activePeople' },
      { to: '/config/categorias', label: 'Categorias', hint: 'Nome e emoji', icon: IconTag, count: 'activeCategories' },
    ],
  },
];

const SECTION_TITLES = {
  'gastos-fixos': 'Gastos fixos',
  'receitas-fixas': 'Receitas fixas',
  'abatimentos-fixos': 'Abatimentos fixos',
  receitas: 'Receitas lançadas',
  cartoes: 'Cartões e Pix',
  pessoas: 'Pessoas',
  categorias: 'Categorias',
};

const isCard = (v) => v.type === 'CREDIT_CARD';

const CARD_FIELDS = [
  { key: 'name', label: 'Nome', type: 'text', required: true },
  { key: 'type', label: 'Tipo', type: 'select', options: PAYMENT_TYPE_OPTIONS, required: true },
  {
    key: 'dueDay',
    label: 'Dia de vencimento',
    hint: 'Compra até esse dia entra na fatura do mês; depois, na do mês seguinte.',
    type: 'number',
    min: 1,
    max: 31,
    showIf: isCard,
  },
  { key: 'creditLimit', label: 'Limite', type: 'money', min: 0 },
  { key: 'color', label: 'Cor', type: 'color' },
  {
    key: 'dueDateFollowsPurchase',
    label: 'Cada compra vence 1 mês depois (ex: Renner)',
    hint: 'Pra cartão de loja que não tem um dia de fechamento fixo.',
    type: 'checkbox',
    advanced: true,
  },
  {
    key: 'creditLimitIncomeType',
    label: 'O limite vem de uma receita fixa',
    hint: 'Ex: Flash. O limite passa a ser o que essa receita depositou no período, mais a sobra do anterior.',
    type: 'select',
    options: INCOME_TYPE_OPTIONS,
    emptyLabel: 'Não, usar o limite acima',
    advanced: true,
  },
  {
    key: 'limitMonthlyDeduction',
    label: 'Descontar do limite usado, por mês',
    hint: 'Ex: anuidade que já vem embutida numa parcela e não ocupa limite.',
    type: 'money',
    min: 0,
    advanced: true,
  },
];

function describeCard(item) {
  const parts = [PAYMENT_TYPE_LABELS[item.type]];
  if (item.dueDateFollowsPurchase) parts.push('vence 1 mês após a compra');
  else if (item.dueDay) parts.push(`vence dia ${item.dueDay}`);
  const limit = item.effectiveCreditLimit ?? item.creditLimit;
  if (limit != null) parts.push(`${formatCurrency(limit - (item.usedLimit || 0))} livres de ${formatCurrency(limit)}`);
  return parts.join(' · ');
}

export default function Config() {
  const appData = useAppData();
  const { people, categories, paymentMethods, reload } = appData;
  const { section } = useParams();
  const location = useLocation();

  if (!section) {
    return (
      <div className="space-y-5">
        <h1 className="text-xl font-bold">Mais</h1>
        {MENU.map((group) => (
          <section key={group.title}>
            <h2 className="text-sm font-medium text-ink2 dark:text-ink2dk px-1 mb-1.5">{group.title}</h2>
            <ul className="bg-surface dark:bg-surfacedk rounded-2xl border border-black/5 dark:border-white/10 divide-y divide-black/5 dark:divide-white/10">
              {group.items.map(({ to, label, hint, icon: Icon, count }) => (
                <li key={to}>
                  <Link to={to} className="flex items-center gap-3 px-4 py-3 active:opacity-60">
                    <Icon width={20} height={20} className="shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{label}</span>
                      <span className="block text-xs text-muted">{hint}</span>
                    </span>
                    {count && <span className="text-sm text-muted tabular-nums">{appData[count].length}</span>}
                    <IconChevronRight width={16} height={16} className="shrink-0 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  if (!SECTION_TITLES[section]) return <Navigate to="/config" replace />;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1 -ml-2">
        <Link to="/config" aria-label="Voltar pra Mais" className="p-2 rounded-full hover:bg-white/10">
          <IconChevronLeft />
        </Link>
        <h1 className="text-xl font-bold">{SECTION_TITLES[section]}</h1>
      </div>

      <Card>
        {section === 'receitas' && <IncomesManager />}
        {section === 'receitas-fixas' && <RecurringIncomeManager />}
        {section === 'gastos-fixos' && <RecurringManager />}
        {section === 'abatimentos-fixos' && <RecurringPaymentManager />}
        {section === 'pessoas' && (
          <EntityManager
            labels={{ add: 'Nova pessoa', edit: 'Editar pessoa' }}
            api={api.people}
            items={people}
            onChanged={reload}
            fields={[
              { key: 'name', label: 'Nome', type: 'text', required: true },
              { key: 'icon', label: 'Emoji', hint: 'Ex: 👩. Aparece ao lado do nome nas telas.', type: 'text' },
              { key: 'color', label: 'Cor', type: 'color' },
              { key: 'isSelf', label: 'Essa pessoa sou eu', hint: 'O saldo do Painel e a Caixa contam só os gastos dela.', type: 'checkbox' },
            ]}
            describe={(item) => (item.isSelf ? 'você' : null)}
          />
        )}
        {section === 'categorias' && (
          <EntityManager
            labels={{ add: 'Nova categoria', edit: 'Editar categoria' }}
            api={api.categories}
            items={categories}
            onChanged={reload}
            fields={[
              { key: 'name', label: 'Nome', type: 'text', required: true },
              { key: 'icon', label: 'Emoji (opcional)', hint: 'Ex: 🍔. Ajuda a achar rápido na hora de lançar.', type: 'text' },
            ]}
          />
        )}
        {section === 'cartoes' && (
          <EntityManager
            labels={{ add: 'Novo cartão', edit: 'Editar cartão' }}
            api={api.paymentMethods}
            items={paymentMethods}
            onChanged={reload}
            fields={CARD_FIELDS}
            initialEditId={location.state?.editId}
            describe={describeCard}
          />
        )}
      </Card>
    </div>
  );
}
