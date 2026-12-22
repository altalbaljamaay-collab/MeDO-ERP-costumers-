import React from 'react';
import { RefreshCw, ShieldAlert, TrendingUp, Wallet, CloudOff } from 'lucide-react';
import type { CurrencyCode, CustomerWithCase } from '../types/erp';
import { convertToBaseYer, formatMoney } from '../lib/currency';

interface KpiRibbonProps {
  customers: CustomerWithCase[];
  displayCurrency: CurrencyCode;
  fxRates: Record<CurrencyCode, number>;
  pendingOutboxCount: number;
  isSyncing: boolean;
  isOfflineMode: boolean;
  onImmediateSync: () => void;
  onOpenOutbox: () => void;
}

export const KpiRibbon: React.FC<KpiRibbonProps> = ({
  customers,
  displayCurrency,
  fxRates,
  pendingOutboxCount,
  isSyncing,
  isOfflineMode,
  onImmediateSync,
  onOpenOutbox,
}) => {
  // Compute base YER sums first using auditable FX rates, then convert to selected display currency
  const toDisplay = (yerAmount: number) => {
    const rate = fxRates[displayCurrency] || 1;
    return yerAmount / rate;
  };

  let totalOverdueYer = 0;
  let recoverableTierABYer = 0;
  let creditBlockedCount = 0;

  for (const c of customers) {
    const overdueYer = convertToBaseYer(c.caseData.overdue_balance, c.currency, fxRates[c.currency]);
    totalOverdueYer += overdueYer;
    if (c.caseData.risk_tier === 'A' || c.caseData.risk_tier === 'B') {
      recoverableTierABYer += overdueYer;
    }
    if (c.is_credit_blocked) {
      creditBlockedCount += 1;
    }
  }

  const recoveryRatio =
    totalOverdueYer > 0 ? Math.round((recoverableTierABYer / totalOverdueYer) * 100) : 0;

  return (
    <section
      aria-label="مؤشرات الأداء الرئيسية"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      {/* 1. Total Overdue Receivables */}
      <div className="fiori-surface rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 text-xs text-[#94A8C4]">
          <span>إجمالي الذمم المتأخرة</span>
          <Wallet className="h-4 w-4 text-[#C9A227] shrink-0" />
        </div>
        <div
          className="mt-2 font-mono text-xl font-semibold tracking-tight text-[#E6EEF8] tabular-nums"
          dir="ltr"
        >
          {formatMoney(toDisplay(totalOverdueYer), displayCurrency)}
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#6D84A5]">
          <span>{customers.length} حساب نشط</span>
          <span aria-hidden="true">·</span>
          <span>بمعادل {displayCurrency}</span>
        </div>
      </div>

      {/* 2. Recoverable Opportunity (Tiers A + B) */}
      <div className="fiori-surface rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 text-xs text-[#94A8C4]">
          <span>فرصة التحصيل (الفئة A + B)</span>
          <TrendingUp className="h-4 w-4 text-emerald-400 shrink-0" />
        </div>
        <div
          className="mt-2 font-mono text-xl font-semibold tracking-tight text-emerald-300 tabular-nums"
          dir="ltr"
        >
          {formatMoney(toDisplay(recoverableTierABYer), displayCurrency)}
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#6D84A5]">
          <span className="tabular-nums">{recoveryRatio}% من إجمالي المتأخرات</span>
          <span aria-hidden="true">·</span>
          <span>أولوية قصوى</span>
        </div>
      </div>

      {/* 3. Credit-Blocked Accounts */}
      <div className="fiori-surface rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 text-xs text-[#94A8C4]">
          <span>الحسابات المجمدة ائتمانياً</span>
          <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-xl font-semibold text-amber-300 tabular-nums">
            {creditBlockedCount}
          </span>
          <span className="text-xs text-[#94A8C4]">حساب موقوف الآجل</span>
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#6D84A5]">
          <span>تجاوز سقف الائتمان</span>
          <span aria-hidden="true">·</span>
          <span>نقدي فقط للجديد</span>
        </div>
      </div>

      {/* 4. Pending IndexedDB Outbox Sync + Immediate Action */}
      <div className="fiori-surface rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 text-xs text-[#94A8C4]">
          <span>طابور المزامنة (IndexedDB)</span>
          <CloudOff className={`h-4 w-4 shrink-0 ${pendingOutboxCount > 0 || isOfflineMode ? 'text-[#C9A227]' : 'text-[#6D84A5]'}`} />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenOutbox}
            className="flex items-baseline gap-1.5 text-start transition-opacity hover:opacity-85"
          >
            <span className={`font-mono text-xl font-semibold tabular-nums ${pendingOutboxCount > 0 ? 'text-[#E8C962]' : 'text-[#E6EEF8]'}`}>
              {pendingOutboxCount}
            </span>
            <span className="text-xs text-[#94A8C4]">
              {pendingOutboxCount === 1 ? 'عملية معلقة' : 'عمليات معلقة'}
            </span>
          </button>

          <button
            type="button"
            onClick={onImmediateSync}
            disabled={isSyncing}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#C9A227] px-3 py-1.5 text-xs font-semibold text-[#0A192F] transition-colors hover:bg-[#DDB73D] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>مزامنة فورية</span>
          </button>
        </div>
        <div className="mt-1.5 text-xs text-[#6D84A5]">
          {isOfflineMode
            ? 'وضع عدم الاتصال مفعل — تُحفظ القيود محلياً'
            : pendingOutboxCount > 0
              ? 'جاهز للترحيل دون إعادة تحميل'
              : 'كافة القيود متزامنة ومطابقة'}
        </div>
      </div>
    </section>
  );
};
