import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import { useAuth } from "./lib/auth";
import Assistant from "./pages/Assistant";
import CalculatorPage from "./pages/Calculator";
import Dashboard from "./pages/Dashboard";
import Inventory from "./pages/Inventory";
import Login from "./pages/Login";
import NotFound from "./pages/NotFound";
import People from "./pages/People";
import PersonDetail from "./pages/PersonDetail";
import Pipeline from "./pages/Pipeline";
import Pricing from "./pages/Pricing";
import QuoteDetail from "./pages/QuoteDetail";
import Quotes from "./pages/Quotes";
import RateSheets from "./pages/RateSheets";
import Reports from "./pages/Reports";
import SettingsPage from "./pages/Settings";
import TaxLocations from "./pages/TaxLocations";

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <div className="grid min-h-screen place-items-center"><Spinner label="Starting" /></div>;
  if (!user)
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    );
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="calculate" element={<CalculatorPage />} />
        <Route path="quotes" element={<Quotes />} />
        <Route path="quotes/:id" element={<QuoteDetail />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="crm" element={<Navigate to="/crm/pipeline" replace />} />
        <Route path="crm/pipeline" element={<Pipeline />} />
        <Route path="crm/people" element={<People />} />
        <Route path="crm/people/:id" element={<PersonDetail />} />
        <Route path="crm/reports" element={<Reports />} />
        <Route path="pricing" element={<Pricing />} />
        <Route path="rates" element={<RateSheets />} />
        <Route path="tax-locations" element={<TaxLocations />} />
        <Route path="assistant" element={<Assistant />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
