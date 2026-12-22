import React, { useState } from 'react';
import {
  CheckCircle2,
  CloudOff,
  Play,
  RefreshCw,
  ShieldCheck,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import type { CustomerWithCase, OutboxRecord } from '../types/erp';
import { executePostArRecoverySettlement } from '../lib/localArLedger';
import { formatDateAr, formatMoney } from '../lib/currency';

interface SecurityTestsModalProps {
  tenantSlug: string;
  customers: CustomerWithCase[];
  outboxItems: OutboxRecord[];
  isOfflineMode: boolean;
  onToggleOffline: () => void;
  onImmediateSync: () => void;
  onClose: () => void;
}

interface TestResult {
  id: string;
  title: string;
  status: 'passed' | 'failed';
  detail: string;
}

export const SecurityTestsModal: React.FC<SecurityTestsModalProps> = ({
  tenantSlug,
  customers,
  outboxItems,
  isOfflineMode,
  onToggleOffline,
  onImmediateSync,
  onClose,
}) => {
  const [results, setResults] = useState<TestResult[]>([]);
  const [running, setRunning] = useState(false);

  const runVerificationSuite = async () => {
    setRunning(true);
    const sampleCustomer = customers[0];
    const next: TestResult[] = [];

    // 1. Cross-tenant RLS test
    try {
      await executePostArRecoverySettlement(tenantSlug, {
        p_tenant_slug: tenantSlug === 'badr-main' ? 'al-noor-branch' : 'badr-main',
        p_customer_id: sampleCustomer?.id || 'fake-id',
        p_settlement_type: 'CASH_DISCOUNT',
        p_currency: 'YER',
        p_exchange_rate: 1,
        p_cash_received: 1000,
        p_discount_pct: 2,
        p_barter_value: 0,
        p_reclassify_amount: 0,
        p_idempotency_key: `rls-test-${Date.now()}`,
      });
      next.push({
        id: 'rls',
        title: 'عزل المستأجرين (Cross-Tenant RLS)',
        status: 'failed',
        detail: 'تم تمرير الطلب رغم اختلاف tenant_slug!',
      });
    } catch (err) {
      next.push({
        id: 'rls',
        title: 'عزل المستأجرين (Cross-Tenant RLS)',
        status: 'passed',
        detail: err instanceof Error ? err.message : 'تم رفض الوصول غير المصرح به',
      });
    }

    // 2. Negative amount rejection test
    try {
      await executePostArRecoverySettlement(tenantSlug, {
        p_tenant_slug: tenantSlug,
        p_customer_id: sampleCustomer?.id || 'fake-id',
        p_settlement_type: 'CASH_DISCOUNT',
        p_currency: 'YER',
        p_exchange_rate: 1,
        p_cash_received: -5000,
        p_discount_pct: 0,
        p_barter_value: 0,
        p_reclassify_amount: 0,
        p_idempotency_key: `neg-test-${Date.now()}`,
      });
      next.push({
        id: 'neg',
        title: 'منع المبالغ السالبة',
        status: 'failed',
        detail: 'قبل النظام قيمة سالبة!',
      });
    } catch (err) {
      next.push({
        id: 'neg',
        title: 'منع المبالغ السالبة',
        status: 'passed',
        detail: err instanceof Error ? err.message : 'تم رفض القيمة السالبة',
      });
    }

    // 3. Discount > 15% rejection test
    try {
      await executePostArRecoverySettlement(tenantSlug, {
        p_tenant_slug: tenantSlug,
        p_customer_id: sampleCustomer?.id || 'fake-id',
        p_settlement_type: 'CASH_DISCOUNT',
        p_currency: 'YER',
        p_exchange_rate: 1,
        p_cash_received: 5000,
        p_discount_pct: 22,
        p_barter_value: 0,
        p_reclassify_amount: 0,
        p_idempotency_key: `disc-test-${Date.now()}`,
      });
      next.push({
        id: 'disc',
        title: 'سقف الخصم النقدي (أقصى حد 15%)',
        status: 'failed',
        detail: 'قبل النظام خصماً يتجاوز 15%!',
      });
    } catch (err) {
      next.push({
        id: 'disc',
        title: 'سقف الخصم النقدي (أقصى حد 15%)',
        status: 'passed',
        detail: err instanceof Error ? err.message : 'تم رفض الخصم الزائد عن 15%',
      });
    }

    setResults(next);
    setRunning(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="فحص الأمان وطابور المزامنة"
    >
      <div className="animate-modal-in flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-slate-400/20 bg-[#112240] text-[#E6EEF8] shadow-2xl sm:rounded-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-400/15 px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold">
              <ShieldCheck className="h-4 w-4 text-[#C9A227]" />
              <span>بوابة التحقق الأمني وطابور عدم الاتصال</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#94A8C4]">
              اختبار عزل المستأجرين RLS، رفض الخصم &gt; 15% والمبالغ السالبة، وفحص طابور IndexedDB
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#94A8C4] hover:bg-white/5 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Offline Simulation Toggle */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-400/15 bg-[#0A192F] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold text-[#E6EEF8]">محاكاة وضع انقطاع الشبكة</div>
              <div className="mt-0.5 text-xs text-[#94A8C4]">
                فعّل هذا الخيار لاختبار تسجيل مقايضة عينية دون إنترنت ثم المزامنة دون إعادة تحميل
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleOffline}
              className={`inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg px-4 text-xs font-bold transition-colors whitespace-nowrap ${
                isOfflineMode
                  ? 'bg-[#C9A227] text-[#0A192F] hover:bg-[#DDB73D]'
                  : 'border border-slate-400/25 bg-[#112240] text-[#E6EEF8] hover:border-[#C9A227]'
              }`}
            >
              {isOfflineMode ? <CloudOff className="h-4 w-4" /> : <Wifi className="h-4 w-4 text-emerald-400" />}
              <span>{isOfflineMode ? 'غير متصل (محاكاة مفعلة)' : 'متصل بالشبكة'}</span>
            </button>
          </div>

          {/* RPC & RLS Validation Tests */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#E6EEF8]">اختبارات حماية RPC / RLS</h3>
              <button
                type="button"
                onClick={runVerificationSuite}
                disabled={running}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#C9A227] px-3.5 text-xs font-bold text-[#0A192F] hover:bg-[#DDB73D] disabled:opacity-60"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{running ? 'جاري الفحص...' : 'تشغيل الاختبارات'}</span>
              </button>
            </div>

            {results.length > 0 && (
              <div className="space-y-2">
                {results.map((r) => (
                  <div
                    key={r.id}
                    className={`rounded-lg border p-3 text-xs ${
                      r.status === 'passed'
                        ? 'border-emerald-500/30 bg-emerald-950/25 text-emerald-100'
                        : 'border-red-500/40 bg-red-950/35 text-red-100'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {r.status === 'passed' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="h-4 w-4 text-red-400 shrink-0" />
                      )}
                      <span>{r.title}</span>
                    </div>
                    <p className="mt-1 opacity-85">{r.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* IndexedDB Outbox Queue Inspector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#E6EEF8]">
                محتويات طابور IndexedDB ({outboxItems.length})
              </h3>
              <button
                type="button"
                onClick={onImmediateSync}
                disabled={outboxItems.length === 0}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#C9A227]/40 bg-[#C9A227]/12 px-3 text-xs font-semibold text-[#E8C962] hover:bg-[#C9A227]/20 disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>مزامنة الآن</span>
              </button>
            </div>

            {outboxItems.length === 0 ? (
              <div className="rounded-lg border border-slate-400/12 bg-[#0A192F] px-4 py-6 text-center text-xs text-[#6D84A5]">
                طابور المزامنة فارغ — جميع التسويات مرحّلة بالكامل.
              </div>
            ) : (
              <div className="space-y-2">
                {outboxItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-[#C9A227]/30 bg-[#0A192F] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#E6EEF8]">
                        {item.customer_name || item.payload.p_customer_id}
                      </span>
                      <span className="font-mono text-[#E8C962]">{item.payload.p_settlement_type}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-[#94A8C4]">
                      <span>المستأجر: {item.tenant_slug}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums" dir="ltr">
                        {formatMoney(
                          item.payload.p_barter_value ||
                            item.payload.p_cash_received ||
                            item.payload.p_reclassify_amount,
                          item.payload.p_currency,
                        )}
                      </span>
                      <span>·</span>
                      <span>{formatDateAr(item.created_at)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
