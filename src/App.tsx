import React from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import type { UserRole } from '../shared/types';
import { AppShell } from './components/AppShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DemoGuideProvider } from './context/DemoGuideContext';
import {
  AdminDashboardPage,
  AuditHistoryPage,
  SecurityAnalyticsPage,
  SettingsPage,
} from './pages/AdminAndSettingsPages';
import {
  AiCopilotPage,
  AiHygieneAnalysisPage,
  InspectionReportAnalyserPage,
  KitchenVisionPrototypePage,
} from './pages/AiIntelligencePages';
import { LoginPage, PortalRouterPage, RegisterPage } from './pages/AuthPages';
import { ConsumerDiscoveryPage } from './pages/ConsumerDiscoveryPage';
import {
  ConsumerScannerPage,
  PublicTrustProfilePage,
  VerificationResultsPage,
} from './pages/ConsumerPortal';
import { FoodTrustGraphPage, SmartRecallPage } from './pages/FoodTrustGraphAndRecallPages';
import {
  CredentialIssuancePage,
  CredentialManagementPage,
  IssuerDashboardPage,
} from './pages/IssuerPortal';
import { LandingPage } from './pages/LandingPage';
import {
  EvidenceLockerPage,
  KitchenDigitalTwinPage,
  RestaurantOperationsPage,
} from './pages/RestaurantOperationsPages';
import {
  HygieneChecklistPage,
  RestaurantDashboardPage,
  RestaurantWalletPage,
} from './pages/RestaurantPortal';
import { ColdChainMonitoringPage, FoodBatchManagementPage } from './pages/SupplyChainPages';
import { SethuTrustPage } from './pages/SethuTrustPage';

function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}) {
  const { user } = useAuth();

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    return (
      <AppShell title="Access Restricted" breadcrumb="Security / Role-Based Access Control">
        <div className="max-w-xl mx-auto bg-white border border-red-200 rounded-xl p-8 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-red-700 mx-auto" />
          <h2 className="text-xl font-bold text-[#0B1F3A]">Role Permission Required</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Your current role (<span className="font-mono font-semibold">{user.role}</span>) does not have
            permission to open this restricted portal. Required role:{' '}
            <span className="font-mono font-semibold">{allowedRoles.join(' / ')}</span>. All restricted
            actions are also enforced independently on the backend API.
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Link
              to="/portal"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52]"
            >
              Switch Role in Portal Directory
            </Link>
            <Link
              to="/verify"
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Open Consumer Scanner
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <DemoGuideProvider>
        <BrowserRouter>
          <Routes>
            {/* 1. Landing */}
            <Route path="/" element={<LandingPage />} />

            {/* 2, 3, 4. Auth & Role Selection */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/portal" element={<PortalRouterPage />} />

            {/* 5, 6, 7. Issuer / Inspector Portal */}
            <Route
              path="/issuer"
              element={
                <ProtectedRoute allowedRoles={['ISSUER', 'INSPECTOR', 'ADMIN']}>
                  <IssuerDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/issuer/issue"
              element={
                <ProtectedRoute allowedRoles={['ISSUER', 'INSPECTOR']}>
                  <CredentialIssuancePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/issuer/credentials"
              element={
                <ProtectedRoute allowedRoles={['ISSUER', 'INSPECTOR', 'ADMIN']}>
                  <CredentialManagementPage />
                </ProtectedRoute>
              }
            />

            {/* 8, 9, 10. Restaurant Holder Portal */}
            <Route
              path="/restaurant"
              element={
                <ProtectedRoute allowedRoles={['RESTAURANT', 'ADMIN', 'ISSUER', 'INSPECTOR']}>
                  <RestaurantDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/restaurant/wallet"
              element={
                <ProtectedRoute allowedRoles={['RESTAURANT', 'ADMIN']}>
                  <RestaurantWalletPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/restaurant/checklist"
              element={
                <ProtectedRoute allowedRoles={['RESTAURANT', 'ADMIN']}>
                  <HygieneChecklistPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/restaurant/operations"
              element={
                <ProtectedRoute allowedRoles={['RESTAURANT', 'ADMIN', 'INSPECTOR', 'ISSUER']}>
                  <RestaurantOperationsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/restaurant/digital-twin"
              element={
                <ProtectedRoute allowedRoles={['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN']}>
                  <KitchenDigitalTwinPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/evidence-locker"
              element={
                <ProtectedRoute allowedRoles={['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER']}>
                  <EvidenceLockerPage />
                </ProtectedRoute>
              }
            />

            {/* 11, 12, 13, 13b. AI Food Safety Intelligence */}
            <Route
              path="/ai/hygiene"
              element={
                <ProtectedRoute allowedRoles={['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER', 'CONSUMER']}>
                  <AiHygieneAnalysisPage />
                </ProtectedRoute>
              }
            />
            <Route path="/ai/copilot" element={<AiCopilotPage />} />
            <Route
              path="/ai/inspector-report"
              element={
                <ProtectedRoute allowedRoles={['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER']}>
                  <InspectionReportAnalyserPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/ai/vision"
              element={
                <ProtectedRoute allowedRoles={['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN']}>
                  <KitchenVisionPrototypePage />
                </ProtectedRoute>
              }
            />

            {/* 14, 15. Supply Chain, Cold Chain, FoodTrust Graph & Smart Recalls */}
            <Route
              path="/supply-chain/batches"
              element={
                <ProtectedRoute allowedRoles={['SUPPLIER', 'RESTAURANT', 'INSPECTOR', 'ADMIN', 'ISSUER', 'CONSUMER']}>
                  <FoodBatchManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/supply-chain/cold-chain"
              element={
                <ProtectedRoute allowedRoles={['SUPPLIER', 'RESTAURANT', 'INSPECTOR', 'ADMIN', 'ISSUER', 'CONSUMER']}>
                  <ColdChainMonitoringPage />
                </ProtectedRoute>
              }
            />
            <Route path="/intelligence/graph" element={<FoodTrustGraphPage />} />
            <Route path="/supply-chain/recalls" element={<SmartRecallPage />} />

            {/* 16, 17, 18. Consumer Verifier, Discovery & Public Trust Profile */}
            <Route path="/discover" element={<ConsumerDiscoveryPage />} />
            <Route path="/verify" element={<ConsumerScannerPage />} />
            <Route path="/verify/:trustId" element={<VerificationResultsPage />} />
            <Route path="/trust/:trustId" element={<PublicTrustProfilePage />} />

            {/* 19, 20, 21, 22. Admin, Security Analytics, Audit History & Settings */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <AdminDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/security"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <SecurityAnalyticsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/audit"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <AuditHistoryPage />
                </ProtectedRoute>
              }
            />
            <Route path="/sethu" element={<SethuTrustPage />} />
            <Route path="/settings" element={<SettingsPage />} />

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </DemoGuideProvider>
    </AuthProvider>
  );
}
