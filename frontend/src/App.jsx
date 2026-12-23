import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import QuickAdd from './pages/QuickAdd';
import Dashboard from './pages/Dashboard';
import Cash from './pages/Cash';
import Planning from './pages/Planning';
import ExpensesList from './pages/ExpensesList';
import History from './pages/History';
import Statement from './pages/Statement';
import Config from './pages/Config';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<QuickAdd />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/caixa" element={<Cash />} />
        <Route path="/planejamento" element={<Planning />} />
        <Route path="/gastos" element={<ExpensesList />} />
        <Route path="/historico" element={<History />} />
        <Route path="/extrato" element={<Statement />} />
        <Route path="/config" element={<Config />} />
        <Route path="/config/:section" element={<Config />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
