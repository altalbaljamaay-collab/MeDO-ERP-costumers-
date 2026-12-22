import React from 'react';
import {
  ArrowDownLeft,
  Clock,
  CloudOff,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from 'lucide-react';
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
  onJumpToCreditQuarantine?: () => void;
  onJumpToUnclassified?: () => void;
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
  onJumpToCreditQuarantine,
  onJumpToUnclassified,
}) => {
  const toDisplay = (yerAmount: number) => yerAmount / (fxRates[displayCurrency] || 1);

  let debitArYer = 0;
  let debitCount = 0;
  let creditAdvanceYer = 0; // negative sum
  let creditCount = 0;
  let recoverableTierABYer = 0;
  let unclassifiedCount = 0;
  let creditBlockedCount = 0;

  for (const c of customers) {
    const rate = fxRates[c.currency] || 1;
    if (c.balance_side === 'DEBIT_AR' && c.current_receivable > 0) {
      const valYer = convertToBaseYer(c.current_receivable, c.currency, rate);
      debitArYer += valYer;
      debitCount += 1;
      if (c.caseData.risk_tier === 'A' || c.caseData.risk_tier === 'B') {
        recoverableTierABYer += valYer;
      }
    } else if (c.balance_side === 'CREDIT_ADVANCE' || c.opening_balance < 0) {
      creditAdvanceYer += convertToBaseYer(c.opening_balance, c.currency, rate);
      creditCount += 1;
    }

    if (!c.caseData.is_aging_classified || c.caseData.risk_tier === 'UNCLASSIFIED') {
      unclassifiedCount += 1;
    }
    if (c.is_credit_blocked) {
      creditBlockedCount += 1;
    }
  }

  const recoveryRatio =
    debitArYer > 0 ? Math.round((recoverableTierABYer / debitArYer) * 100) : 0;

  return (
    <section
      aria-label="مؤشرات الأداء الرئيسية"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
    >
      {/* 1. Positive Debit AR */}
      <div className="fiori-surface rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 text-xs text-[#94A8C4]">
          <span>إجمالي الذمم المدينة الموجبة (Debit AR)</span>
          <Wallet className="h-4 w-4 text-[#C9A227] shrink-0" />
        </div>
        <div
          className="mt-2 font-mono text-xl font-semibold tracking-tight text-[#E6EEF8] tabular-nums"
          dir="ltr"
        >
          {formatMoney(toDisplay(debitArYer), displayCurrency)}
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#6D84A5]">
          <span className="tabular-nums">{debitCount.toLocaleString('en-US')} حساب مدين</span>
          <span aria-hidden="true">·</span>
          <span>بمعادل {displayCurrency}</span>
        </div>
      </div>

      {/* 2. Credit / Negative Advance Balances (Quarantined) */}
      <button
        type="button"
        onClick={onJumpToCreditQuarantine}
        className="fiori-surface rounded-xl p-4 text-start transition-colors hover:border-sky-400/40"
      >
        <div className="flex items-center justify-between gap-2 text-xs text-[#94A8C4]">
          <span>الأرصدة الدائنة / السلف (Credit / Negative)</span>
          <ArrowDownLeft className="h-4 w-4 text-sky-400 shrink-0" />
        </div>
        <div
          className="mt-2 font-mono text-xl font-semibold tracking-tight text-sky-300 tabular-nums"
          dir="ltr"
        >
          {formatMoney(toDisplay(creditAdvanceYer), displayCurrency)}
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#6D84A5]">
          <span className="tabular-nums">{creditCount.toLocaleString('en-US')} حساب معزول</span>
          <span aria-hidden="true">·</span>
          <span>لا تُحتسب ضمن المتأخرات</span>
        </div>
      </button>

      {/* 3. Recoverable Opportunity (Tiers A + B) */}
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
          <span className="tabular-nums">{recoveryRatio}% من الذمم الموجبة</span>
          <span aria-hidden="true">·</span>
          <span>أولوية قصوى</span>
        </div>
      </div>

      {/* 4. Unclassified Aging Accounts */}
      <button
        type="button"
        onClick={onJumpToUnclassified}
        className="fiori-surface rounded-xl p-4 text-start transition-colors hover:border-[#C9A227]/40"
      >
        <div className="flex items-center justify-between gap-2 text-xs text-[#94A8C4]">
          <span>حسابات غير مصنفة عمرياً</span>
          <Clock className="h-4 w-4 text-[#94A8C4] shrink-0" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-xl font-semibold text-[#E6EEF8] tabular-nums">
            {unclassifiedCount.toLocaleString('en-US')}
          </span>
          <span className="text-xs text-[#94A8C4]">بانتظار تواريخ الفواتير</span>
        </div>
        <div className="mt-1.5 text-xs text-[#6D84A5]">
          لا يُفرض تصنيف A/B/C/D على الأرصدة الافتتاحية الخام
        </div>
      </button>

      {/* 5. Credit-Blocked Accounts */}
      <div className="fiori-surface rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 text-xs text-[#94A8C4]">
          <span>الحسابات المجمدة ائتمانياً</span>
          <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-xl font-semibold text-amber-300 tabular-nums">
            {creditBlockedCount.toLocaleString('en-US')}
          </span>
          <span className="text-xs text-[#94A8C4]">حساب موقوف الآجل</span>
        </div>
        <div className="mt-1.5 text-xs text-[#6D84A5]">
          تجاوز سقف الائتمان الموجب · نقدي فقط للجديد
        </div>
      </div>

      {/* 6. Pending IndexedDB Outbox Sync */}
      <div className="fiori-surface rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 text-xs text-[#94A8C4]">
          <span>طابور المزامنة (IndexedDB)</span>
          <CloudOff
            className={`h-4 w-4 shrink-0 ${
              pendingOutboxCount > 0 || isOfflineMode ? 'text-[#C9A227]' : 'text-[#6D84A5]'
            }`}
          />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenOutbox}
            className="flex items-baseline gap-1.5 text-start transition-opacity hover:opacity-85"
          >
            <span
              className={`font-mono text-xl font-semibold tabular-nums ${
                pendingOutboxCount > 0 ? 'text-[#E8C962]' : 'text-[#E6EEF8]'
              }`}
            >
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
