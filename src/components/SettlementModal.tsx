import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudOff, Scale, X } from 'lucide-react';
import type {
  CurrencyCode,
  CustomerWithCase,
  SettlementRpcPayload,
  SettlementType,
} from '../types/erp';
import {
  CURRENCY_META,
  DEFAULT_FX_RATES_TO_YER,
  formatMoney,
  parseSanitizedNumber,
} from '../lib/currency';

interface SettlementModalProps {
  customer: CustomerWithCase | null;
  tenantSlug: string;
  isOfflineMode: boolean;
  onClose: () => void;
  onSubmit: (
    payload: SettlementRpcPayload,
    customerName: string,
  ) => Promise<{ status: string; message: string }>;
}

const SETTLEMENT_TABS: Array<{ type: SettlementType; label: string; desc: string }> = [
  { type: 'CASH_DISCOUNT', label: 'خصم نقدي', desc: 'سداد معجل بخصم 0% إلى 15%' },
  { type: 'BARTER', label: 'مقايضة عينية', desc: 'أصل / محصول / مواد بسعر عادل' },
  { type: 'RECLASSIFY_DOUBTFUL', label: 'مشكوك فيها', desc: 'إعادة تصنيف لمخصص الديون' },
  { type: 'WRITE_OFF', label: 'إعدام دين', desc: 'إقفال محاسبي بموافقة رسمية' },
];

const BARTER_CATEGORIES = [
  'محاصيل زراعية (بن، حبوب، عسل)',
  'مواد بناء وحديد وإسمنت',
  'بضائع ومخزون تجاري سريع الدوران',
  'منظومات طاقة شمسية وبطاريات',
  'معدات وأصول ثابتة / مركبات',
  'خدمات نقل وشحن ولوجستيات',
];

export const SettlementModal: React.FC<SettlementModalProps> = ({
  customer,
  tenantSlug,
  isOfflineMode,
  onClose,
  onSubmit,
}) => {
  const [type, setType] = useState<SettlementType>('CASH_DISCOUNT');
  const [currency, setCurrency] = useState<CurrencyCode>(customer?.currency ?? 'YER');
  const [exchangeRateInput, setExchangeRateInput] = useState<string>(
    String(DEFAULT_FX_RATES_TO_YER[customer?.currency ?? 'YER']),
  );
  const [cashInput, setCashInput] = useState<string>(() =>
    customer ? String(Math.round(customer.current_receivable * 0.5)) : '0',
  );
  const [discountPctInput, setDiscountPctInput] = useState<string>('4');
  const [barterValueInput, setBarterValueInput] = useState<string>(() =>
    customer ? String(Math.round(customer.current_receivable * 0.4)) : '0',
  );
  const [barterCategory, setBarterCategory] = useState<string>(BARTER_CATEGORIES[0]);
  const [barterDescription, setBarterDescription] = useState<string>('');
  const [barterQtyInput, setBarterQtyInput] = useState<string>('1');
  const [barterUnit, setBarterUnit] = useState<string>('وحدة');
  const [reclassifyInput, setReclassifyInput] = useState<string>(() =>
    customer ? String(customer.current_receivable) : '0',
  );
  const [referenceNote, setReferenceNote] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync currency defaults when customer switches
  const activeCurrency = customer ? currency : 'YER';

  const exchangeRate = parseSanitizedNumber(exchangeRateInput, 0);
  const cashAmount = parseSanitizedNumber(cashInput, 0);
  const discountPct = parseSanitizedNumber(discountPctInput, 0);
  const barterValue = parseSanitizedNumber(barterValueInput, 0);
  const reclassifyAmount = parseSanitizedNumber(reclassifyInput, 0);
  const barterQty = parseSanitizedNumber(barterQtyInput, 1);

  const preview = useMemo(() => {
    if (type === 'CASH_DISCOUNT') {
      const validDiscount = Math.max(0, Math.min(15, discountPct));
      const reduction =
        cashAmount > 0 ? Math.round((cashAmount / (1 - validDiscount / 100)) * 100) / 100 : 0;
      const discountGranted = Math.max(0, Math.round((reduction - cashAmount) * 100) / 100);
      return {
        totalReduction: reduction,
        discountGranted,
        debit:
          validDiscount > 0
            ? '1010-CASH / 5140-CASH-DISCOUNT-EXPENSE'
            : '1010-CASH-AND-BANK',
        credit: '1200-ACCOUNTS-RECEIVABLE',
      };
    }
    if (type === 'BARTER') {
      return {
        totalReduction: barterValue,
        discountGranted: 0,
        debit: '1350-BARTER-INVENTORY-ASSETS',
        credit: '1200-ACCOUNTS-RECEIVABLE',
      };
    }
    if (type === 'RECLASSIFY_DOUBTFUL') {
      return {
        totalReduction: reclassifyAmount,
        discountGranted: 0,
        debit: '1290-DOUBTFUL-ACCOUNTS-PROVISION',
        credit: '1200-ACCOUNTS-RECEIVABLE',
      };
    }
    return {
      totalReduction: reclassifyAmount,
      discountGranted: 0,
      debit: '5290-BAD-DEBT-WRITE-OFF-EXPENSE',
      credit: '1200-ACCOUNTS-RECEIVABLE',
    };
  }, [type, cashAmount, discountPct, barterValue, reclassifyAmount]);

  if (!customer) return null;

  const handleCurrencyChange = (next: CurrencyCode) => {
    setCurrency(next);
    setExchangeRateInput(String(DEFAULT_FX_RATES_TO_YER[next]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const payload: SettlementRpcPayload = {
      p_tenant_slug: tenantSlug,
      p_customer_id: customer.id,
      p_settlement_type: type,
      p_currency: activeCurrency,
      p_exchange_rate: exchangeRate,
      p_cash_received: type === 'CASH_DISCOUNT' ? cashAmount : 0,
      p_discount_pct: type === 'CASH_DISCOUNT' ? discountPct : 0,
      p_barter_value: type === 'BARTER' ? barterValue : 0,
      p_reclassify_amount:
        type === 'RECLASSIFY_DOUBTFUL' || type === 'WRITE_OFF' ? reclassifyAmount : 0,
      p_barter_asset_category: type === 'BARTER' ? barterCategory : undefined,
      p_barter_description: type === 'BARTER' ? barterDescription.trim() || barterCategory : undefined,
      p_barter_quantity: type === 'BARTER' ? Math.max(1, barterQty) : undefined,
      p_barter_unit: type === 'BARTER' ? barterUnit.trim() || 'وحدة' : undefined,
      p_idempotency_key: `rpc-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      p_reference_note: referenceNote.trim() || undefined,
      p_posted_by: 'المحصل الميداني',
    };

    setSubmitting(true);
    try {
      await onSubmit(payload, customer.customer_name);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر ترحيل القيد المحاسبي');
    } finally {
      setSubmitting(false);
    }
  };

  const overReceivable = preview.totalReduction > customer.current_receivable + 0.01;
  const discountOutOfBounds = type === 'CASH_DISCOUNT' && (discountPct < 0 || discountPct > 15);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settlement-modal-title"
    >
      <div className="animate-modal-in flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-slate-400/20 bg-[#112240] text-[#E6EEF8] shadow-2xl sm:rounded-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-400/15 px-5 py-4">
          <div className="min-w-0">
            <h2 id="settlement-modal-title" className="truncate text-base font-bold text-[#E6EEF8]">
              ترحيل تسوية مزدوجة القيد
            </h2>
            <p className="mt-0.5 truncate text-xs text-[#94A8C4]">
              <span className="font-mono text-[#E8C962]">{customer.customer_code}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{customer.customer_name}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatMoney(customer.current_receivable, customer.currency)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-[#94A8C4] hover:bg-white/5 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Settlement Type Segmented Tabs */}
          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#0A192F] p-1 sm:grid-cols-4">
            {SETTLEMENT_TABS.map((tab) => (
              <button
                key={tab.type}
                type="button"
                onClick={() => {
                  setType(tab.type);
                  setErrorMsg(null);
                }}
                className={`min-h-[40px] rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  type === tab.type
                    ? 'bg-[#C9A227] text-[#0A192F]'
                    : 'text-[#94A8C4] hover:bg-white/5 hover:text-[#E6EEF8]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {isOfflineMode && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#C9A227]/35 bg-[#C9A227]/10 px-3.5 py-2.5 text-xs text-[#F3D878]">
              <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-[#C9A227]" />
              <span>
                وضع عدم الاتصال نشط: سيُحفظ طلب التسوية في طابور IndexedDB ويُرحَّل تلقائياً عبر{' '}
                <code className="font-mono">post_ar_recovery_settlement</code> فور عودة الشبكة أو الضغط على «مزامنة فورية».
              </span>
            </div>
          )}

          {/* Currency & Auditable FX Rate */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">العملة</label>
              <select
                value={activeCurrency}
                onChange={(e) => handleCurrencyChange(e.target.value as CurrencyCode)}
                className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-sm text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
              >
                {(['YER', 'SAR', 'USD'] as CurrencyCode[]).map((code) => (
                  <option key={code} value={code}>
                    {code} — {CURRENCY_META[code].labelAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">
                سعر الصرف التدقيقي (مقابل YER)
              </label>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={exchangeRateInput}
                onChange={(e) => setExchangeRateInput(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 font-mono text-sm text-[#E6EEF8] tabular-nums focus:border-[#C9A227] focus:outline-none"
              />
            </div>
          </div>

          {/* Fields per settlement type */}
          {type === 'CASH_DISCOUNT' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">
                  المبلغ النقدي المستلم ({activeCurrency})
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  value={cashInput}
                  onChange={(e) => setCashInput(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 font-mono text-sm text-[#E6EEF8] tabular-nums focus:border-[#C9A227] focus:outline-none"
                  placeholder="مثال: 500000"
                />
              </div>
              <div>
                <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#94A8C4]">
                  <span>نسبة الخصم النقدي (0% – 15%)</span>
                  <span className="font-mono text-[#E8C962] tabular-nums">{discountPct}%</span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  value={discountPctInput}
                  onChange={(e) => setDiscountPctInput(e.target.value)}
                  className={`min-h-[44px] w-full rounded-lg border bg-[#0A192F] px-3 font-mono text-sm text-[#E6EEF8] tabular-nums focus:outline-none ${
                    discountOutOfBounds
                      ? 'border-red-500 focus:border-red-400'
                      : 'border-slate-400/20 focus:border-[#C9A227]'
                  }`}
                />
              </div>
            </div>
          )}

          {type === 'BARTER' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">فئة الأصل العيني</label>
                  <select
                    value={barterCategory}
                    onChange={(e) => setBarterCategory(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-sm text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
                  >
                    {BARTER_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">
                    القيمة العادلة المتفق عليها ({activeCurrency})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    value={barterValueInput}
                    onChange={(e) => setBarterValueInput(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 font-mono text-sm text-[#E6EEF8] tabular-nums focus:border-[#C9A227] focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">الكمية</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    value={barterQtyInput}
                    onChange={(e) => setBarterQtyInput(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 font-mono text-sm text-[#E6EEF8] tabular-nums focus:border-[#C9A227] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">الوحدة</label>
                  <input
                    type="text"
                    value={barterUnit}
                    onChange={(e) => setBarterUnit(e.target.value)}
                    placeholder="شوال / طن / قطعة"
                    className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-sm text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">
                  وصف الأصل ومحضر الاستلام
                </label>
                <input
                  type="text"
                  value={barterDescription}
                  onChange={(e) => setBarterDescription(e.target.value)}
                  placeholder="مثال: 10 أشولة بن درجة أولى — مستلم بمخزن رقم 1"
                  className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-sm text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
                />
              </div>
            </div>
          )}

          {(type === 'RECLASSIFY_DOUBTFUL' || type === 'WRITE_OFF') && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">
                {type === 'RECLASSIFY_DOUBTFUL'
                  ? `المبلغ المعاد تصنيفه كديون مشكوك فيها (${activeCurrency})`
                  : `مبلغ الإعدام المعتمد (${activeCurrency})`}
              </label>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={reclassifyInput}
                onChange={(e) => setReclassifyInput(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 font-mono text-sm text-[#E6EEF8] tabular-nums focus:border-[#C9A227] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">ملاحظة مرجعية / رقم السند</label>
            <input
              type="text"
              value={referenceNote}
              onChange={(e) => setReferenceNote(e.target.value)}
              placeholder="مثال: سند قبض #4082 أو محضر تقييم لجنة المقايضة"
              className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-sm text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
            />
          </div>

          {/* Double-Entry Preview */}
          <div className="rounded-lg border border-slate-400/15 bg-[#0A192F] p-3.5 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#E6EEF8]">
              <Scale className="h-4 w-4 text-[#C9A227]" />
              <span>معاينة القيد المحاسبي المزدوج</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[#94A8C4]">
              <span>إجمالي تخفيض الذمة</span>
              <span className={`font-mono font-semibold tabular-nums ${overReceivable ? 'text-red-400' : 'text-emerald-300'}`} dir="ltr">
                {formatMoney(preview.totalReduction, activeCurrency)}
              </span>
            </div>
            {type === 'CASH_DISCOUNT' && preview.discountGranted > 0 && (
              <div className="flex items-center justify-between gap-2 text-[#94A8C4]">
                <span>مصروف الخصم الممنوح</span>
                <span className="font-mono text-[#E8C962] tabular-nums" dir="ltr">
                  {formatMoney(preview.discountGranted, activeCurrency)}
                </span>
              </div>
            )}
            <div className="border-t border-slate-400/10 pt-2 space-y-1 font-mono text-[11px]" dir="ltr">
              <div className="flex justify-between gap-2 text-emerald-300/90">
                <span>DR</span>
                <span className="truncate">{preview.debit}</span>
              </div>
              <div className="flex justify-between gap-2 text-[#94A8C4]">
                <span>CR</span>
                <span className="truncate">{preview.credit}</span>
              </div>
            </div>
          </div>

          {(errorMsg || discountOutOfBounds || overReceivable) && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2.5 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>
                {errorMsg ||
                  (discountOutOfBounds
                    ? 'قيمة الخصم خارج النطاق المسموح (0% إلى 15%) — سيرفضها الـ RPC.'
                    : 'إجمالي التخفيض يتجاوز رصيد الذمة الحالي للعميل.')}
              </span>
            </div>
          )}

          {/* Footer actions */}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg border border-slate-400/20 px-4 text-sm font-medium text-[#94A8C4] transition-colors hover:bg-white/5 hover:text-white"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#C9A227] px-5 text-sm font-bold text-[#0A192F] transition-colors hover:bg-[#DDB73D] disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {submitting
                  ? 'جاري التنفيذ...'
                  : isOfflineMode
                    ? 'حفظ في طابور عدم الاتصال'
                    : 'اعتماد وترحيل القيد'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
