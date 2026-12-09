import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import { useAuth } from "./lib/auth";
import Login from "./pages/Login";

// Each page loads on first visit, so the first screen appears sooner
const Assistant = lazy(() => import("./pages/Assistant"));
const CalculatorPage = lazy(() => import("./pages/Calculator"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Inventory = lazy(() => import("./pages/Inventory"));
const NotFound = lazy(() => import("./pages/NotFound"));
const People = lazy(() => import("./pages/People"));
const PersonDetail = lazy(() => import("./pages/PersonDetail"));
const Pipeline = lazy(() => import("./pages/Pipeline"));
const Pricing = lazy(() => import("./pages/Pricing"));
const QuoteDetail = lazy(() => import("./pages/QuoteDetail"));
const Quotes = lazy(() => import("./pages/Quotes"));
const RateSheets = lazy(() => import("./pages/RateSheets"));
const Reports = lazy(() => import("./pages/Reports"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const TaxLocations = lazy(() => import("./pages/TaxLocations"));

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
