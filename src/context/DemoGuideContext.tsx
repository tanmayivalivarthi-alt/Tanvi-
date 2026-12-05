import React, { createContext, useContext, useState } from 'react';

export interface DemoStep {
  id: number;
  title: string;
  description: string;
  targetRoute: string;
  demoEmail?: string;
  roleLabel: string;
  verificationMode: 'LIVE_SETHU' | 'LOCAL_DEMO' | 'HYBRID';
}

export const PLATFORM_WALKTHROUGH_STEPS: DemoStep[] = [
  {
    id: 1,
    title: 'Inspect Sethu Trust Infrastructure',
    description:
      'Open the Sethu Trust Hub to inspect live Sethu API connectivity, the active Organization Issuer DID, approved FoodSafe schema (chainforge-foodsafe-licence-v1), protected credentials, and Sample Kitchen’s active vc+sd-jwt credential.',
    targetRoute: '/sethu',
    demoEmail: 'issuer@foodsafe.demo',
    roleLabel: 'Sethu Integration · Live',
    verificationMode: 'LIVE_SETHU',
  },
  {
    id: 2,
    title: 'Generate Selective-Disclosure QR Presentation',
    description:
      'Enter Sample Kitchen’s Wallet, choose specific disclosable claims, generate a fresh single-use-nonce Sethu presentation, and download its QR PNG or copy the verification URL.',
    targetRoute: '/restaurant/wallet',
    demoEmail: 'kitchen@foodsafe.demo',
    roleLabel: 'Restaurant Holder · Live Sethu',
    verificationMode: 'LIVE_SETHU',
  },
  {
    id: 3,
    title: 'Scan/Upload QR or Verify Credential via Sethu',
    description:
      'Use Camera, Upload QR Image, or direct Presentation ID verification to run live 9-point checks verified through Sethu (/v1/verify) and confirm anti-replay protection (409 NONCE_REPLAYED) on re-use.',
    targetRoute: '/verify',
    demoEmail: 'consumer@foodsafe.demo',
    roleLabel: 'Consumer Verifier · Live Sethu',
    verificationMode: 'LIVE_SETHU',
  },
  {
    id: 4,
    title: 'Explore 3-Level Trust Passport, Attack Simulator & Voice AI',
    description:
      'Compare credentials verified through Sethu with the local Ed25519 simulation verifier, toggle Consumer/Partner/Auditor views, test tamper/mismatch/outage scenarios, and generate 5-language Gemini explanations.',
    targetRoute: '/verify/BFS-001',
    demoEmail: 'consumer@foodsafe.demo',
    roleLabel: 'Consumer Verifier · Hybrid',
    verificationMode: 'HYBRID',
  },
  {
    id: 5,
    title: 'Trace Dish Allergens Back to Chilled Ingredient Batches',
    description:
      'Filter dishes by dietary allergens, trace ingredients to SHA-256 hash-chained dairy batches, and inspect structured consumer incident reporting.',
    targetRoute: '/trust/BFS-001',
    demoEmail: 'consumer@foodsafe.demo',
    roleLabel: 'Public Trust · Local Ledger',
    verificationMode: 'LOCAL_DEMO',
  },
  {
    id: 6,
    title: 'Run 6-Step FoodTrust Incident Cascade & Recall Engine',
    description:
      'Trigger the simulated chiller excursion cascade on the FoodTrust Graph to observe propagation across Digital Twin, Batch Ledger, Recall Engine, Credentials, and GS1 EPCIS export.',
    targetRoute: '/intelligence/graph',
    demoEmail: 'inspector@foodsafe.demo',
    roleLabel: 'Trust Graph · Simulation',
    verificationMode: 'LOCAL_DEMO',
  },
  {
    id: 7,
    title: 'Inspect Kitchen Digital Twin, Evidence Locker & AI Copilot',
    description:
      'Review Schedule 4 zone monitoring, seal and verify compliance files via SHA-256 in the Evidence Locker, and query the Schedule 4 & HACCP-grounded AI Safety Copilot.',
    targetRoute: '/ai/copilot',
    demoEmail: 'kitchen@foodsafe.demo',
    roleLabel: 'AI & Operations · Live Gemini',
    verificationMode: 'HYBRID',
  },
  {
    id: 8,
    title: 'Verify Audit Hash-Chains & Run 10 Security Tests',
    description:
      'Sign in as Platform Administrator to inspect tamper-evident audit logs, verify revoked credential history, and execute all 10 live cryptographic and RBAC security tests.',
    targetRoute: '/admin/security',
    demoEmail: 'admin@foodsafe.demo',
    roleLabel: 'Admin Security · Hybrid',
    verificationMode: 'HYBRID',
  },
];

interface DemoGuideContextValue {
  open: boolean;
  setOpen: (v: boolean) => void;
  activeStepId: number;
  setActiveStepId: (id: number) => void;
  completedIds: number[];
  toggleComplete: (id: number) => void;
  markComplete: (id: number) => void;
  resetProgress: () => void;
}

const DemoGuideContext = createContext<DemoGuideContextValue | null>(null);

export function DemoGuideProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [activeStepId, setActiveStepId] = useState(1);
  const [completedIds, setCompletedIds] = useState<number[]>([]);

  const toggleComplete = (id: number) => {
    setCompletedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const markComplete = (id: number) => {
    setCompletedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const resetProgress = () => {
    setCompletedIds([]);
    setActiveStepId(1);
  };

  return (
    <DemoGuideContext.Provider
      value={{
        open,
        setOpen,
        activeStepId,
        setActiveStepId,
        completedIds,
        toggleComplete,
        markComplete,
        resetProgress,
      }}
    >
      {children}
    </DemoGuideContext.Provider>
  );
}

export function useDemoGuide(): DemoGuideContextValue {
  const ctx = useContext(DemoGuideContext);
  if (!ctx) throw new Error('useDemoGuide must be used inside DemoGuideProvider');
  return ctx;
}
