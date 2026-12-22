import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { CustomersReceivablesSuite } from './components/CustomersReceivablesSuite';
import { SettlementModal } from './components/SettlementModal';
import { WhatsAppDrawer } from './components/WhatsAppDrawer';
import { ImportModal } from './components/ImportModal';
import { SecurityTestsModal } from './components/SecurityTestsModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { DEFAULT_FX_RATES_TO_YER } from './lib/currency';
import {
  executePostArRecoverySettlement,
  fetchTenantAiRevenue,
  fetchTenantCustomers,
  fetchTenantLedger,
  postAiRevenueEntryLocal,
  updateCollectionCaseFollowup,
  upsertImportedCustomers,
} from './lib/localArLedger';
import {
  enqueueOutboxSettlement,
  getPendingOutboxItems,
  subscribeOutboxEvents,
  triggerImmediateOutboxSync,
} from './lib/medoArOutbox';
import {
  TENANTS,
  type AiRevenueAllocation,
  type AiRevenueEntry,
  type ArRecoveryLedgerEntry,
  type BarterSettlement,
  type CaseStatus,
  type CurrencyCode,
  type CustomerWithCase,
  type OutboxRecord,
  type RiskTier,
  type SettlementRpcPayload,
  type ToastMessage,
} from './types/erp';

export default function App() {
  const browserOnline = useOnlineStatus();
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const isOfflineMode = !browserOnline || simulatedOffline;

  const [tenantSlug, setTenantSlug] = useState<string>(TENANTS[0].slug);
  const [displayCurrency, setDisplayCurrency] = useState<CurrencyCode>('YER');
  const [customers, setCustomers] = useState<CustomerWithCase[]>([]);
  const [ledger, setLedger] = useState<ArRecoveryLedgerEntry[]>([]);
  const [barter, setBarter] = useState<BarterSettlement[]>([]);
  const [aiEntries, setAiEntries] = useState<AiRevenueEntry[]>([]);
  const [aiAllocations, setAiAllocations] = useState<AiRevenueAllocation[]>([]);
  const [outboxItems, setOutboxItems] = useState<OutboxRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);

  const [settlementCustomer, setSettlementCustomer] = useState<CustomerWithCase | null>(null);
  const [whatsAppCustomer, setWhatsAppCustomer] = useState<CustomerWithCase | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showSecurity, setShowSecurity] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const tenant = TENANTS.find((t) => t.slug === tenantSlug) || TENANTS[0];

  const pushToast = useCallback(
    (kind: ToastMessage['kind'], title: string, detail?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, detail }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  const refreshData = useCallback(
    async (slug = tenantSlug) => {
      try {
        const [custData, ledgerData, aiData, pending] = await Promise.all([
          fetchTenantCustomers(slug),
          fetchTenantLedger(slug),
          fetchTenantAiRevenue(slug),
          getPendingOutboxItems(slug),
        ]);
        setCustomers(custData);
        setLedger(ledgerData.ledger);
        setBarter(ledgerData.barter);
        setAiEntries(aiData.entries);
        setAiAllocations(aiData.allocations);
        setOutboxItems(pending);
      } catch (err) {
        pushToast(
          'error',
          'تعذر تحميل بيانات المستأجر',
          err instanceof Error ? err.message : undefined,
        );
      } finally {
        setLoading(false);
      }
    },
    [tenantSlug, pushToast],
  );

  useEffect(() => {
    setLoading(true);
    void refreshData(tenantSlug);
  }, [tenantSlug, refreshData]);

  // Register offline-first Service Worker (safe no-op if restricted inside preview iframe)
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/service-worker.js', { scope: '/' })
        .catch(() => {
          // Preview environments may restrict SW registration; client outbox still runs seamlessly
        });
    }
  }, []);

  const handleImmediateSync = useCallback(async () => {
    if (isSyncing) return;
    if (isOfflineMode) {
      pushToast(
        'warning',
        'الشبكة غير متصلة حالياً',
        'أعد الاتصال أو عطّل محاكاة الانقطاع لإتمام المزامنة الفورية.',
      );
      return;
    }
    setIsSyncing(true);
    try {
      const summary = await triggerImmediateOutboxSync(tenantSlug, async (item) => {
        await executePostArRecoverySettlement(item.tenant_slug, item.payload);
      });
      await refreshData(tenantSlug);
      if (summary.synced > 0) {
        pushToast(
          'success',
          `تمت مزامنة ${summary.synced} عملية بنجاح`,
          summary.remaining > 0 ? `المتبقي: ${summary.remaining}` : 'تم تحديث الأرصدة دون إعادة تحميل.',
        );
      } else if (summary.failed > 0) {
        pushToast(
          'error',
          `تعذرت مزامنة ${summary.failed} عملية`,
          'تحقق من تفاصيل الطابور في فحص RLS / المزامنة.',
        );
      } else {
        pushToast('info', 'الطابور متزامن بالكامل', 'لا توجد عمليات معلقة للترحيل.');
      }
    } finally {
      setIsSyncing(false);
    }
  }, [isSyncing, isOfflineMode, tenantSlug, refreshData, pushToast]);

  // Subscribe to Service Worker / BroadcastChannel events (zero window.location.reload)
  useEffect(() => {
    return subscribeOutboxEvents((evt) => {
      if (evt.type === 'MEDO_AR_QUEUED_OFFLINE') {
        void getPendingOutboxItems(tenantSlug).then(setOutboxItems);
      } else if (evt.type === 'MEDO_AR_SYNC_COMPLETE') {
        void refreshData(tenantSlug);
      }
    });
  }, [tenantSlug, refreshData]);

  // Auto-flush IndexedDB outbox when connectivity returns
  useEffect(() => {
    if (!isOfflineMode && outboxItems.length > 0 && !isSyncing) {
      const timer = setTimeout(() => {
        void handleImmediateSync();
      }, 600);
      return () => clearTimeout(timer);
    }
  }, [isOfflineMode, outboxItems.length, isSyncing, handleImmediateSync]);

  const handleSettlementSubmit = async (
    payload: SettlementRpcPayload,
    customerName: string,
  ): Promise<{ status: string; message: string }> => {
    // Always validate domain constraints immediately so negative amounts or discount > 15% never enter outbox
    if (payload.p_cash_received < 0 || payload.p_barter_value < 0 || payload.p_reclassify_amount < 0) {
      throw new Error('NEGATIVE_AMOUNT_REJECTED (22023): يُمنع إدخال مبالغ سالبة في قيود التسوية');
    }
    if (payload.p_discount_pct < 0 || payload.p_discount_pct > 15) {
      throw new Error('DISCOUNT_OUT_OF_BOUNDS (22023): نسبة الخصم يجب أن تكون بين 0% و 15% فقط');
    }
    if (!Number.isFinite(payload.p_exchange_rate) || payload.p_exchange_rate <= 0) {
      throw new Error('INVALID_FX_RATE (22023): سعر الصرف يجب أن يكون أكبر من صفر');
    }

    if (isOfflineMode) {
      await enqueueOutboxSettlement(payload, tenantSlug, customerName, 'OFFLINE_MANUAL_OR_NETWORK');
      const updated = await getPendingOutboxItems(tenantSlug);
      setOutboxItems(updated);
      pushToast(
        'warning',
        'تم الحفظ في طابور عدم الاتصال',
        `العملية معلقة الآن (${updated.length}) — ستُرحَّل عند عودة الاتصال دون إعادة تحميل.`,
      );
      return { status: 'QUEUED_OFFLINE', message: 'تم حفظ القيد في طابور IndexedDB' };
    }

    const result = await executePostArRecoverySettlement(tenantSlug, payload);
    await refreshData(tenantSlug);
    pushToast(
      'success',
      'تم ترحيل القيد المزدوج بنجاح',
      result.debit_account ? `${result.debit_account} ← ${result.credit_account}` : undefined,
    );
    return { status: result.status, message: 'تم الترحيل بنجاح' };
  };

  const handleLogFollowup = async (
    customerId: string,
    templateId: string,
    nextFollowupDate: string,
    status?: CaseStatus,
  ) => {
    await updateCollectionCaseFollowup(tenantSlug, customerId, templateId, nextFollowupDate, status);
    await refreshData(tenantSlug);
    pushToast('success', 'تم توثيق المتابعة', `موعد المتابعة القادمة: ${nextFollowupDate}`);
  };

  const handleCommitImport = async (
    rows: Array<{
      customer_code: string;
      customer_name: string;
      sector: string;
      phone: string;
      currency: CurrencyCode;
      credit_limit: number;
      current_receivable: number;
      days_past_due: number;
      risk_tier: RiskTier;
    }>,
  ) => {
    const res = await upsertImportedCustomers(tenantSlug, rows);
    await refreshData(tenantSlug);
    pushToast(
      'success',
      'اكتمل استيراد العملاء',
      `تمت إضافة ${res.inserted} حساب جديد وتحديث ${res.updated} حساب.`,
    );
    return res;
  };

  const handlePostAiRevenue = async (input: {
    tenant_slug: string;
    source_name: string;
    channel: string;
    currency: CurrencyCode;
    exchange_rate: number;
    gross_amount: number;
    notes?: string;
  }) => {
    await postAiRevenueEntryLocal(tenantSlug, input);
    await refreshData(tenantSlug);
    pushToast(
      'success',
      'تم ترحيل إيراد جسر الذكاء الاصطناعي',
      'وُزِّع تلقائياً بنسب 50% ديون / 20% بنية / 20% احتياطي / 10% تطوير.',
    );
  };

  return (
    <>
      <CustomersReceivablesSuite
        tenant={tenant}
        onSelectTenant={setTenantSlug}
        customers={customers}
        ledger={ledger}
        barter={barter}
        aiEntries={aiEntries}
        aiAllocations={aiAllocations}
        loading={loading}
        displayCurrency={displayCurrency}
        onChangeDisplayCurrency={setDisplayCurrency}
        fxRates={DEFAULT_FX_RATES_TO_YER}
        pendingOutboxCount={outboxItems.length}
        isSyncing={isSyncing}
        isOfflineMode={isOfflineMode}
        onImmediateSync={() => void handleImmediateSync()}
        onOpenSettlement={(c) => setSettlementCustomer(c)}
        onOpenWhatsApp={(c) => setWhatsAppCustomer(c)}
        onOpenImport={() => setShowImport(true)}
        onOpenSecurity={() => setShowSecurity(true)}
        onPostAiRevenue={handlePostAiRevenue}
      />

      {settlementCustomer && (
        <SettlementModal
          customer={settlementCustomer}
          tenantSlug={tenantSlug}
          isOfflineMode={isOfflineMode}
          onClose={() => setSettlementCustomer(null)}
          onSubmit={handleSettlementSubmit}
        />
      )}

      {whatsAppCustomer && (
        <WhatsAppDrawer
          customer={whatsAppCustomer}
          companyName={tenant.name}
          onClose={() => setWhatsAppCustomer(null)}
          onLogFollowup={handleLogFollowup}
        />
      )}

      {showImport && (
        <ImportModal
          tenantSlug={tenantSlug}
          onClose={() => setShowImport(false)}
          onCommitImport={handleCommitImport}
        />
      )}

      {showSecurity && (
        <SecurityTestsModal
          tenantSlug={tenantSlug}
          customers={customers}
          outboxItems={outboxItems}
          isOfflineMode={isOfflineMode}
          onToggleOffline={() => setSimulatedOffline((v) => !v)}
          onImmediateSync={() => void handleImmediateSync()}
          onClose={() => setShowSecurity(false)}
        />
      )}

      {/* Toast Stack (strictly non-blocking, zero window.alert) */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-16 left-4 right-4 z-[60] flex flex-col gap-2 pointer-events-none sm:left-4 sm:right-auto sm:w-96"
        >
          {toasts.map((t) => {
            const palette =
              t.kind === 'success'
                ? 'border-emerald-500/40 bg-[#0F243D] text-emerald-100'
                : t.kind === 'warning'
                  ? 'border-[#C9A227]/50 bg-[#1B2335] text-[#F5DC86]'
                  : t.kind === 'error'
                    ? 'border-red-500/50 bg-[#2A1622] text-red-100'
                    : 'border-slate-400/30 bg-[#112240] text-[#E6EEF8]';
            const Icon =
              t.kind === 'success'
                ? CheckCircle2
                : t.kind === 'warning' || t.kind === 'error'
                  ? AlertTriangle
                  : Info;
            return (
              <div
                key={t.id}
                className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border p-3.5 shadow-xl backdrop-blur-md ${palette}`}
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-1 text-xs">
                  <div className="font-bold">{t.title}</div>
                  {t.detail && <p className="mt-0.5 opacity-85">{t.detail}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                  aria-label="إغلاق التنبيه"
                  className="text-current opacity-60 hover:opacity-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
