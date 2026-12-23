import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import ErrorBoundary from './ErrorBoundary';
import ServerStatus from './ServerStatus';
import { IconPlus, IconDashboard, IconWallet, IconTarget, IconList, IconTrend, IconMore, IconReceipt } from './icons';

const DASHBOARD = { to: '/dashboard', label: 'Painel', icon: IconDashboard };
const EXPENSES = { to: '/gastos', label: 'Gastos', icon: IconList };
const CASH = { to: '/caixa', label: 'Caixa', icon: IconWallet };
const MORE = { to: '/config', label: 'Mais', icon: IconMore };

// No celular cabem 5: o dia a dia fica na barra, o resto entra por "Mais"
// (que continua aceso nessas telas). No computador, tudo aparece no menu.
const UNDER_MORE = [
  { to: '/extrato', label: 'Extrato por pessoa', icon: IconReceipt },
  { to: '/planejamento', label: 'Planejamento', icon: IconTarget },
  { to: '/historico', label: 'Histórico', icon: IconTrend },
];
const SIDEBAR = [DASHBOARD, EXPENSES, CASH, ...UNDER_MORE, MORE];

function BottomLink({ to, label, icon: Icon, active }) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={`flex flex-col items-center justify-center gap-0.5 py-2 text-xs ${active ? 'text-accent font-medium' : 'text-ink2dk'}`}
    >
      <Icon width={22} height={22} />
      <span>{label}</span>
    </Link>
  );
}

export default function Layout() {
  const { pathname } = useLocation();
  const moreActive = pathname.startsWith('/config') || UNDER_MORE.some((t) => pathname.startsWith(t.to));

  return (
    <div className="min-h-screen bg-page dark:bg-pagedk lg:flex">
      <aside className="hidden lg:flex flex-col gap-1 w-60 shrink-0 h-screen sticky top-0 p-4 border-r border-white/10 bg-surfacedk">
        <p className="text-lg font-bold px-3 py-2">Finanças</p>
        <NavLink
          to="/"
          end
          className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold py-2.5 mb-3"
        >
          <IconPlus width={18} height={18} /> Lançar
        </NavLink>
        {SIDEBAR.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                isActive ? 'bg-white/10 text-accent' : 'text-ink2dk hover:bg-white/5'
              }`
            }
          >
            <Icon width={18} height={18} /> {label}
          </NavLink>
        ))}
      </aside>

      <div className="flex-1 min-w-0">
        <ServerStatus />
        <main className="pb-28 lg:pb-10 max-w-2xl w-full mx-auto px-4 pt-4">
          <ErrorBoundary key={pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-surface dark:bg-surfacedk border-t border-black/10 dark:border-white/10 safe-bottom z-20">
        <div className="max-w-2xl mx-auto grid grid-cols-5 items-end">
          <BottomLink {...DASHBOARD} active={pathname.startsWith('/dashboard')} />
          <BottomLink {...EXPENSES} active={pathname.startsWith('/gastos')} />
          <Link
            to="/"
            aria-current={pathname === '/' ? 'page' : undefined}
            className="flex flex-col items-center gap-0.5 pb-2 text-xs font-medium"
          >
            <span
              className={`-mt-5 w-14 h-14 rounded-full bg-blue-600 text-white flex items-center justify-center ring-4 ${
                pathname === '/' ? 'ring-blue-400/50' : 'ring-pagedk'
              }`}
            >
              <IconPlus width={26} height={26} />
            </span>
            <span className={pathname === '/' ? 'text-accent' : 'text-ink2dk'}>Lançar</span>
          </Link>
          <BottomLink {...CASH} active={pathname.startsWith('/caixa')} />
          <BottomLink {...MORE} active={moreActive} />
        </div>
      </nav>
    </div>
  );
}
