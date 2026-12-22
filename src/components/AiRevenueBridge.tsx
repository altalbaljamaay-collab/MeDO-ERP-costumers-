import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus } from 'lucide-react';
import type { AiRevenueAllocation, AiRevenueEntry, CurrencyCode } from '../types/erp';
import {
  CURRENCY_META,
  DEFAULT_FX_RATES_TO_YER,
  formatDateAr,
  formatMoney,
  parseSanitizedNumber,
} from '../lib/currency';

interface AiRevenueBridgeProps {
  tenantSlug: string;
  entries: AiRevenueEntry[];
  allocations: AiRevenueAllocation[];
  displayCurrency: CurrencyCode;
  fxRates: Record<CurrencyCode, number>;
  onPostEntry: (input: {
    tenant_slug: string;
    source_name: string;
    channel: string;
    currency: CurrencyCode;
    exchange_rate: number;
    gross_amount: number;
    notes?: string;
  }) => Promise<void>;
}

const BUCKET_META = [
  {
    code: 'DEBT_REPAYMENT',
    label: 'سداد المديونيات',
    pct: 50,
    account: '2110-AI-BRIDGE-DEBT-FUND',
    barClass: 'bg-[#C9A227]',
    textClass: 'text-[#E8C962]',
  },
  {
    code: 'INFRA_POWER_INTERNET',
    label: 'البنية التحتية (إنترنت وطاقة)',
    pct: 20,
    account: '5610-AI-INFRA-POWER-NET',
    barClass: 'bg-sky-400',
    textClass: 'text-sky-300',
  },
  {
    code: 'RESERVE',
    label: 'صندوق الاحتياطي',
    pct: 20,
    account: '3150-AI-BRIDGE-RESERVE',
    barClass: 'bg-emerald-400',
    textClass: 'text-emerald-300',
  },
  {
    code: 'MARKETING_DEV',
    label: 'التسويق والتطوير',
    pct: 10,
    account: '5720-AI-MARKETING-AND-DEV',
    barClass: 'bg-slate-400',
    textClass: 'text-slate-300',
  },
] as const;

export const AiRevenueBridge: React.FC<AiRevenueBridgeProps> = ({
  tenantSlug,
  entries,
  allocations,
  displayCurrency,
  fxRates,
  onPostEntry,
}) => {
  const [sourceName, setSourceName] = useState('');
  const [channel, setChannel] = useState('اشتراكات شهرية SaaS');
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [rateInput, setRateInput] = useState(String(DEFAULT_FX_RATES_TO_YER.USD));
  const [amountInput, setAmountInput] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const totalsYer = useMemo(() => {
    let gross = 0;
    let debt = 0;
    let infra = 0;
    let reserve = 0;
    let mkt = 0;
    for (const e of entries) {
      gross += e.base_yer_amount;
      debt += e.debt_repayment_50 * e.exchange_rate;
      infra += e.infra_energy_20 * e.exchange_rate;
      reserve += e.reserve_20 * e.exchange_rate;
      mkt += e.marketing_dev_10 * e.exchange_rate;
    }
    const div = fxRates[displayCurrency] || 1;
    return {
      gross: gross / div,
      debt: debt / div,
      infra: infra / div,
      reserve: reserve / div,
      mkt: mkt / div,
    };
  }, [entries, displayCurrency, fxRates]);

  const parsedAmount = parseSanitizedNumber(amountInput, 0);
  const parsedRate = parseSanitizedNumber(rateInput, 0);

  const previewSplit = useMemo(() => {
    if (parsedAmount <= 0) return { debt: 0, infra: 0, reserve: 0, mkt: 0 };
    const debt = Math.round(parsedAmount * 0.5 * 100) / 100;
    const infra = Math.round(parsedAmount * 0.2 * 100) / 100;
    const reserve = Math.round(parsedAmount * 0.2 * 100) / 100;
    const mkt = Math.round((parsedAmount - debt - infra - reserve) * 100) / 100;
    return { debt, infra, reserve, mkt };
  }, [parsedAmount]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!sourceName.trim()) {
      setErrorMsg('يرجى إدخال اسم مصدر الدخل.');
      return;
    }
    if (parsedAmount <= 0) {
      setErrorMsg('قيمة الإيراد يجب أن تكون رقماً موجباً أكبر من صفر.');
      return;
    }
    if (parsedRate <= 0) {
      setErrorMsg('سعر الصرف التدقيقي يجب أن يكون أكبر من صفر.');
      return;
    }
    setSubmitting(true);
    try {
      await onPostEntry({
        tenant_slug: tenantSlug,
        source_name: sourceName,
        channel,
        currency,
        exchange_rate: parsedRate,
        gross_amount: parsedAmount,
        notes,
      });
      setSourceName('');
      setAmountInput('');
      setNotes('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تسجيل إيراد مركز الربحية');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header summary */}
      <div className="fiori-surface rounded-xl p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-[#E6EEF8]">
              جسر دخل الذكاء الاصطناعي — مركز ربحية معزول
            </h2>
            <p className="mt-1 text-xs text-[#94A8C4]">
              توزيع محاسبي تلقائي صارم لكل إيراد وارد: 50% سداد المديونيات · 20% بنية تحتية · 20% احتياطي · 10% تسويق وتطوير
            </p>
          </div>
          <div className="text-start sm:text-end">
            <div className="text-xs text-[#94A8C4]">إجمالي إيرادات المركز ({displayCurrency})</div>
            <div className="font-mono text-2xl font-semibold text-[#E8C962] tabular-nums" dir="ltr">
              {formatMoney(totalsYer.gross, displayCurrency)}
            </div>
          </div>
        </div>

        {/* Stacked proportional bar */}
        <div className="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-[#0A192F]">
          <div className="h-full bg-[#C9A227]" style={{ width: '50%' }} title="50% سداد المديونيات" />
          <div className="h-full bg-sky-400" style={{ width: '20%' }} title="20% البنية التحتية" />
          <div className="h-full bg-emerald-400" style={{ width: '20%' }} title="20% الاحتياطي" />
          <div className="h-full bg-slate-400" style={{ width: '10%' }} title="10% التسويق والتطوير" />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {BUCKET_META.map((bucket) => {
            const value =
              bucket.code === 'DEBT_REPAYMENT'
                ? totalsYer.debt
                : bucket.code === 'INFRA_POWER_INTERNET'
                  ? totalsYer.infra
                  : bucket.code === 'RESERVE'
                    ? totalsYer.reserve
                    : totalsYer.mkt;
            return (
              <div
                key={bucket.code}
                className="rounded-lg border border-slate-400/12 bg-[#0A192F] p-3.5"
              >
                <div className="flex items-center justify-between text-xs text-[#94A8C4]">
                  <span>{bucket.label}</span>
                  <span className={`font-mono font-semibold tabular-nums ${bucket.textClass}`}>
                    {bucket.pct}%
                  </span>
                </div>
                <div className="mt-1.5 font-mono text-base font-semibold text-[#E6EEF8] tabular-nums" dir="ltr">
                  {formatMoney(value, displayCurrency)}
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-[#6D84A5]" dir="ltr">
                  {bucket.account}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Entry form + Recent ledger split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <form onSubmit={handleSubmit} className="fiori-surface rounded-xl p-5 space-y-3.5 lg:col-span-5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#E6EEF8]">
            <Plus className="h-4 w-4 text-[#C9A227]" />
            <span>تسجيل إيراد جديد مع توزيع 50/20/20/10</span>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#94A8C4]">مصدر الإيراد</label>
            <input
              type="text"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              placeholder="مثال: اشتراكات أتمتة واتساب — دفعة يناير"
              className="min-h-[42px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-sm text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[#94A8C4]">القناة</label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-xs text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
              >
                <option value="اشتراكات شهرية SaaS">اشتراكات شهرية SaaS</option>
                <option value="مشاريع تنفيذية">مشاريع تنفيذية</option>
                <option value="خدمات أتمتة وتكامل">خدمات أتمتة وتكامل</option>
                <option value="تدريب واستشارات">تدريب واستشارات</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A8C4]">العملة</label>
              <select
                value={currency}
                onChange={(e) => {
                  const next = e.target.value as CurrencyCode;
                  setCurrency(next);
                  setRateInput(String(DEFAULT_FX_RATES_TO_YER[next]));
                }}
                className="min-h-[42px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-xs text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
              >
                {(['USD', 'SAR', 'YER'] as CurrencyCode[]).map((c) => (
                  <option key={c} value={c}>
                    {c} — {CURRENCY_META[c].labelAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[#94A8C4]">إجمالي المبلغ</label>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="1000"
                className="min-h-[42px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 font-mono text-sm text-[#E6EEF8] tabular-nums focus:border-[#C9A227] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A8C4]">سعر الصرف (إلى YER)</label>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 font-mono text-sm text-[#E6EEF8] tabular-nums focus:border-[#C9A227] focus:outline-none"
              />
            </div>
          </div>

          {parsedAmount > 0 && (
            <div className="rounded-lg border border-slate-400/12 bg-[#0A192F] p-3 text-xs space-y-1">
              <div className="flex justify-between text-[#E8C962]">
                <span>سداد المديونيات (50%)</span>
                <span className="font-mono tabular-nums" dir="ltr">
                  {formatMoney(previewSplit.debt, currency)}
                </span>
              </div>
              <div className="flex justify-between text-sky-300">
                <span>البنية التحتية (20%)</span>
                <span className="font-mono tabular-nums" dir="ltr">
                  {formatMoney(previewSplit.infra, currency)}
                </span>
              </div>
              <div className="flex justify-between text-emerald-300">
                <span>الاحتياطي (20%)</span>
                <span className="font-mono tabular-nums" dir="ltr">
                  {formatMoney(previewSplit.reserve, currency)}
                </span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>التسويق والتطوير (10%)</span>
                <span className="font-mono tabular-nums" dir="ltr">
                  {formatMoney(previewSplit.mkt, currency)}
                </span>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs text-[#94A8C4]">ملاحظة (اختياري)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مرجع الحوالة أو رقم الفاتورة"
              className="min-h-[42px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-sm text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
            />
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#C9A227] px-4 text-sm font-bold text-[#0A192F] transition-colors hover:bg-[#DDB73D] disabled:opacity-60"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{submitting ? 'جاري الترحيل...' : 'ترحيل وتوزيع تلقائي'}</span>
          </button>
        </form>

        <div className="fiori-surface rounded-xl p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#E6EEF8]">سجل إيرادات وتوزيعات المركز</h3>
            <span className="text-xs text-[#6D84A5] tabular-nums">
              {entries.length} إيراد · {allocations.length} قيد توزيع
            </span>
          </div>

          {entries.length === 0 ? (
            <div className="mt-6 rounded-lg border border-slate-400/10 bg-[#0A192F] px-4 py-10 text-center text-xs text-[#94A8C4]">
              لا توجد إيرادات مسجلة في مركز ربحية الذكاء الاصطناعي لهذا المستأجر بعد.
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[580px] border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-400/15 text-[#94A8C4]">
                    <th className="py-2.5 pl-3 font-medium">المصدر</th>
                    <th className="px-2 py-2.5 font-medium">الإجمالي</th>
                    <th className="px-2 py-2.5 font-medium">ديون 50%</th>
                    <th className="px-2 py-2.5 font-medium">بنية 20%</th>
                    <th className="px-2 py-2.5 font-medium">احتياطي 20%</th>
                    <th className="pr-2 py-2.5 font-medium">تطوير 10%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-400/10">
                  {entries.map((e) => (
                    <tr key={e.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 pl-3">
                        <div className="font-semibold text-[#E6EEF8]">{e.source_name}</div>
                        <div className="mt-0.5 text-[11px] text-[#6D84A5]">
                          {e.channel} · {formatDateAr(e.posted_at)} · FX {e.exchange_rate}
                        </div>
                      </td>
                      <td className="px-2 py-3 font-mono font-semibold text-[#E6EEF8] tabular-nums" dir="ltr">
                        {formatMoney(e.gross_amount, e.currency)}
                      </td>
                      <td className="px-2 py-3 font-mono text-[#E8C962] tabular-nums" dir="ltr">
                        {formatMoney(e.debt_repayment_50, e.currency)}
                      </td>
                      <td className="px-2 py-3 font-mono text-sky-300 tabular-nums" dir="ltr">
                        {formatMoney(e.infra_energy_20, e.currency)}
                      </td>
                      <td className="px-2 py-3 font-mono text-emerald-300 tabular-nums" dir="ltr">
                        {formatMoney(e.reserve_20, e.currency)}
                      </td>
                      <td className="pr-2 py-3 font-mono text-slate-300 tabular-nums" dir="ltr">
                        {formatMoney(e.marketing_dev_10, e.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
