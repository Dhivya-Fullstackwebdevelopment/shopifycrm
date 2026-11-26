import { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { useAuth } from './context/AuthContext';
import { Role } from './types';
import { Spinner } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Orders from './pages/Orders';
import OrderDetails from './pages/OrderDetails';
import OrderForm from './pages/OrderForm';
import Customers from './pages/Customers';
import BulkImport from './pages/BulkImport';
import AIInsights from './pages/AIInsights';
import Shopify from './pages/Shopify';
import Reports from './pages/Reports';
import Settings from './pages/Settings';

function Protected({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { user, loading, can } = useAuth(); const loc = useLocation();
  if (loading) return <div className="grid h-screen place-items-center"><Spinner className="h-6 w-6" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (roles && !can(...roles)) return <div className="p-10 text-center"><h1 className="text-lg font-bold">Access denied</h1><p className="text-ink-500">Your role doesn’t have access to this page.</p></div>;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Protected><AppLayout /></Protected>}>
        <Route index element={<Dashboard />} />
        <Route path="orders" element={<Orders />} />
        <Route path="orders/new" element={<OrderForm />} />
        <Route path="orders/:id" element={<OrderDetails />} />
        <Route path="orders/:id/edit" element={<OrderForm />} />
        <Route path="customers" element={<Customers />} />
        <Route path="import" element={<Protected roles={['MANAGER']}><BulkImport /></Protected>} />
        <Route path="ai" element={<AIInsights />} />
        <Route path="shopify" element={<Shopify />} />
        <Route path="reports" element={<Reports />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
