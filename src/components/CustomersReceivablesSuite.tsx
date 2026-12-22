import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpenCheck,
  Building2,
  Cpu,
  MessageCircle,
  Search,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import type {
  AiRevenueAllocation,
  AiRevenueEntry,
  ArRecoveryLedgerEntry,
  BarterSettlement,
  CurrencyCode,
  CustomerWithCase,
  RiskTier,
  TenantInfo,
} from '../types/erp';
import { TENANTS } from '../types/erp';
import { formatDateAr, formatMoney } from '../lib/currency';
import { KpiRibbon } from './KpiRibbon';
import { LedgerAuditView } from './LedgerAuditView';
import { AiRevenueBridge } from './AiRevenueBridge';
import { PWAInstallButton } from './PWAInstallButton';

export type ActiveTab = 'customers' | 'ledger' | 'ai-bridge';

interface CustomersReceivablesSuiteProps {
  tenant: TenantInfo;
  onSelectTenant: (slug: string) => void;
  customers: CustomerWithCase[];
  ledger: ArRecoveryLedgerEntry[];
  barter: BarterSettlement[];
  aiEntries: AiRevenueEntry[];
  aiAllocations: AiRevenueAllocation[];
  loading: boolean;
  displayCurrency: CurrencyCode;
  onChangeDisplayCurrency: (curr: CurrencyCode) => void;
  fxRates: Record<CurrencyCode, number>;
  pendingOutboxCount: number;
  isSyncing: boolean;
  isOfflineMode: boolean;
  onImmediateSync: () => void;
  onOpenSettlement: (customer: CustomerWithCase) => void;
  onOpenWhatsApp: (customer: CustomerWithCase) => void;
  onOpenImport: () => void;
  onOpenSecurity: () => void;
  onPostAiRevenue: (input: {
    tenant_slug: string;
    source_name: string;
    channel: string;
    currency: CurrencyCode;
    exchange_rate: number;
    gross_amount: number;
    notes?: string;
  }) => Promise<void>;
}

const RISK_LABEL: Record<RiskTier, string> = {
  A: 'فئة A · منخفضة',
  B: 'فئة B · قابلة للتحصيل',
  C: 'فئة C · متأخرة',
  D: 'فئة D · حرجة',
};

const RISK_COLOR: Record<RiskTier, string> = {
  A: 'text-emerald-300',
  B: 'text-[#E8C962]',
  C: 'text-amber-300',
  D: 'text-red-300',
};

const STATUS_LABEL: Record<string, string> = {
  OPEN: 'مفتوحة',
  NEGOTIATING: 'تفاوض جاري',
  SCHEDULED: 'مجدولة',
  BARTER_PENDING: 'مقايضة مقترحة',
  DOUBTFUL: 'مشكوك فيها',
  SETTLED: 'مسددة',
  WRITTEN_OFF: 'معدومة',
};

export const CustomersReceivablesSuite: React.FC<CustomersReceivablesSuiteProps> = ({
  tenant,
  onSelectTenant,
  customers,
  ledger,
  barter,
  aiEntries,
  aiAllocations,
  loading,
  displayCurrency,
  onChangeDisplayCurrency,
  fxRates,
  pendingOutboxCount,
  isSyncing,
  isOfflineMode,
  onImmediateSync,
  onOpenSettlement,
  onOpenWhatsApp,
  onOpenImport,
  onOpenSecurity,
  onPostAiRevenue,
}) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('customers');
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'ALL' | RiskTier>('ALL');
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | CurrencyCode>('ALL');
  const [blockedOnly, setBlockedOnly] = useState(false);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (tierFilter !== 'ALL' && c.caseData.risk_tier !== tierFilter) return false;
      if (currencyFilter !== 'ALL' && c.currency !== currencyFilter) return false;
      if (blockedOnly && !c.is_credit_blocked) return false;
      if (q) {
        const hay = `${c.customer_code} ${c.customer_name} ${c.sector} ${c.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [customers, search, tierFilter, currencyFilter, blockedOnly]);

  return (
    <div className="min-h-screen bg-[#0A192F] text-[#E6EEF8] flex flex-col">
      {/* Top Bar — clean 3-zone contract, <= 56px mobile height */}
      <header className="sticky top-0 z-30 border-b border-slate-400/15 bg-[#0A192F]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 lg:gap-8 lg:px-6">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('customers')}
            className="text-lg font-bold tracking-tight text-[#E8C962] whitespace-nowrap shrink-0"
          >
            ميدو ارب
          </button>

          {/* Zone 2: Desktop concise nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('customers')}
              className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'customers'
                  ? 'border-[#C9A227] text-[#E6EEF8]'
                  : 'border-transparent text-[#94A8C4] hover:text-[#E6EEF8]'
              }`}
            >
              العملاء والذمم
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ledger')}
              className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'ledger'
                  ? 'border-[#C9A227] text-[#E6EEF8]'
                  : 'border-transparent text-[#94A8C4] hover:text-[#E6EEF8]'
              }`}
            >
              القيود والمقايضات
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ai-bridge')}
              className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'ai-bridge'
                  ? 'border-[#C9A227] text-[#E6EEF8]'
                  : 'border-transparent text-[#94A8C4] hover:text-[#E6EEF8]'
              }`}
            >
              جسر الذكاء الاصطناعي
            </button>
          </nav>

          {/* Zone 3: Single primary action (+ install button only when browser fires installable) */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#C9A227] px-3.5 py-1.5 text-xs font-bold text-[#0A192F] transition-colors hover:bg-[#DDB73D] whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span>استيراد CSV/XLSX</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-24 md:pb-10 lg:px-6 space-y-5">
        {/* Workspace Context Toolbar (kept out of top bar per design contract) */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-[#E6EEF8] sm:text-2xl">
              {activeTab === 'customers'
                ? 'إدارة العملاء والذمم المدينة'
                : activeTab === 'ledger'
                  ? 'سجل القيود المزدوجة والمقايضات'
                  : 'جسر دخل الذكاء الاصطناعي'}
            </h1>
            <p className="mt-0.5 text-xs text-[#94A8C4]">
              {tenant.name}
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono">{tenant.slug}</span>
              {isOfflineMode && (
                <>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="text-[#E8C962]">وضع عدم الاتصال</span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-400/20 bg-[#112240] px-2.5">
              <Building2 className="h-3.5 w-3.5 text-[#C9A227] shrink-0" />
              <select
                aria-label="اختيار المنشأة / المستأجر"
                value={tenant.slug}
                onChange={(e) => onSelectTenant(e.target.value)}
                className="min-h-[38px] bg-transparent text-xs font-medium text-[#E6EEF8] focus:outline-none"
              >
                {TENANTS.map((t) => (
                  <option key={t.slug} value={t.slug} className="bg-[#112240] text-[#E6EEF8]">
                    {t.branchLabel}
                  </option>
                ))}
              </select>
            </div>

            <select
              aria-label="عملة عرض المؤشرات"
              value={displayCurrency}
              onChange={(e) => onChangeDisplayCurrency(e.target.value as CurrencyCode)}
              className="min-h-[40px] rounded-lg border border-slate-400/20 bg-[#112240] px-2.5 font-mono text-xs text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
            >
              <option value="YER">عرض: YER</option>
              <option value="SAR">عرض: SAR</option>
              <option value="USD">عرض: USD</option>
            </select>

            <button
              type="button"
              onClick={onOpenSecurity}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-400/20 bg-[#112240] px-3 text-xs font-medium text-[#E6EEF8] transition-colors hover:border-[#C9A227]/50 whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#C9A227] shrink-0" />
              <span>فحص RLS / المزامنة</span>
            </button>
          </div>
        </div>

        {/* KPI Ribbon */}
        <KpiRibbon
          customers={customers}
          displayCurrency={displayCurrency}
          fxRates={fxRates}
          pendingOutboxCount={pendingOutboxCount}
          isSyncing={isSyncing}
          isOfflineMode={isOfflineMode}
          onImmediateSync={onImmediateSync}
          onOpenOutbox={onOpenSecurity}
        />

        {/* Active View */}
        {activeTab === 'customers' && (
          <section className="space-y-4">
            {/* Filter Controls */}
            <div className="fiori-surface rounded-xl p-3.5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6D84A5]" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="ابحث بالاسم، رمز العميل، القطاع، أو الهاتف..."
                    className="min-h-[42px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] pr-9 pl-3 text-sm text-[#E6EEF8] placeholder:text-[#6D84A5] focus:border-[#C9A227] focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Risk Tier Segmented Filter */}
                  <div className="inline-flex rounded-lg bg-[#0A192F] p-1 border border-slate-400/12">
                    {(['ALL', 'A', 'B', 'C', 'D'] as const).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => setTierFilter(tier)}
                        className={`min-h-[34px] rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          tierFilter === tier
                            ? 'bg-[#C9A227] text-[#0A192F]'
                            : 'text-[#94A8C4] hover:text-[#E6EEF8]'
                        }`}
                      >
                        {tier === 'ALL' ? 'الكل' : tier}
                      </button>
                    ))}
                  </div>

                  {/* Currency Filter */}
                  <select
                    aria-label="تصفية حسب العملة"
                    value={currencyFilter}
                    onChange={(e) => setCurrencyFilter(e.target.value as 'ALL' | CurrencyCode)}
                    className="min-h-[42px] rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-xs text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
                  >
                    <option value="ALL">كل العملات</option>
                    <option value="YER">YER</option>
                    <option value="SAR">SAR</option>
                    <option value="USD">USD</option>
                  </select>

                  {/* Credit-blocked toggle */}
                  <button
                    type="button"
                    onClick={() => setBlockedOnly((v) => !v)}
                    className={`min-h-[42px] rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      blockedOnly
                        ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                        : 'border-slate-400/20 bg-[#0A192F] text-[#94A8C4] hover:text-[#E6EEF8]'
                    }`}
                  >
                    المجمدة ائتمانياً فقط
                  </button>
                </div>
              </div>
            </div>

            {/* Loading / Empty / Data */}
            {loading ? (
              <div className="fiori-surface rounded-xl p-8 space-y-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-12 rounded-lg bg-[#0A192F]/80 animate-pulse" />
                ))}
              </div>
            ) : filteredCustomers.length === 0 ? (
              <div className="fiori-surface rounded-xl px-5 py-12 text-center">
                <p className="text-sm font-semibold text-[#E6EEF8]">
                  لا توجد حسابات مطابقة لمعايير التصفية الحالية
                </p>
                <p className="mt-1 text-xs text-[#94A8C4]">
                  جرّب تعديل البحث أو الفلاتر، أو قم باستيراد ملف CSV/XLSX جديد.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setTierFilter('ALL');
                    setCurrencyFilter('ALL');
                    setBlockedOnly(false);
                  }}
                  className="mt-4 min-h-[40px] rounded-lg border border-[#C9A227]/40 px-4 text-xs font-semibold text-[#E8C962] hover:bg-[#C9A227]/10"
                >
                  إعادة ضبط الفلاتر
                </button>
              </div>
            ) : (
              <>
                {/* Mobile Touch Cards (< md) — zero horizontal overflow at 360px */}
                <div className="space-y-3 md:hidden">
                  {filteredCustomers.map((c) => (
                    <article
                      key={c.id}
                      className="fiori-surface rounded-xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-[#E6EEF8]">
                            {c.customer_name}
                          </h3>
                          <p className="mt-0.5 text-xs text-[#94A8C4]">
                            <span className="font-mono text-[#E8C962]">{c.customer_code}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{c.sector}</span>
                          </p>
                        </div>
                        <span className={`text-xs font-semibold shrink-0 ${RISK_COLOR[c.caseData.risk_tier]}`}>
                          {c.caseData.risk_tier}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 border-t border-slate-400/10 pt-2.5 text-xs">
                        <div>
                          <div className="text-[#6D84A5]">الذمة الحالية</div>
                          <div className="mt-0.5 font-mono text-sm font-semibold text-[#E6EEF8] tabular-nums" dir="ltr">
                            {formatMoney(c.current_receivable, c.currency)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#6D84A5]">سقف الائتمان</div>
                          <div className="mt-0.5 font-mono text-sm text-[#94A8C4] tabular-nums" dir="ltr">
                            {formatMoney(c.credit_limit, c.currency)}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#94A8C4]">
                        <span className={c.is_credit_blocked ? 'text-amber-300 font-semibold' : 'text-emerald-300'}>
                          {c.is_credit_blocked ? 'مجمد ائتمانياً' : 'سقف سليم'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{STATUS_LABEL[c.caseData.status] || c.caseData.status}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">تأخير {c.caseData.days_past_due} يوم</span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onOpenSettlement(c)}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#C9A227] px-3 text-xs font-bold text-[#0A192F] active:scale-[0.99]"
                        >
                          <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                          <span>تسوية / مقايضة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenWhatsApp(c)}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-400/25 bg-[#0A192F] px-3 text-xs font-semibold text-[#E6EEF8] active:scale-[0.99]"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          <span>واتساب</span>
                        </button>
                      </div>
                    </article>
                  ))}
                </div>

                {/* Desktop Dense Tabular Grid (>= md) */}
                <div className="hidden md:block fiori-surface overflow-hidden rounded-xl">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[920px] border-collapse text-right text-xs">
                      <thead>
                        <tr className="border-b border-slate-400/15 bg-[#0E1E36] text-[#94A8C4]">
                          <th className="px-4 py-3 font-medium">العميل</th>
                          <th className="px-3 py-3 font-medium">المخاطر والحالة</th>
                          <th className="px-3 py-3 font-medium">الرصيد المستحق</th>
                          <th className="px-3 py-3 font-medium">سقف الائتمان</th>
                          <th className="px-3 py-3 font-medium">أيام التأخير</th>
                          <th className="px-3 py-3 font-medium">المتابعة القادمة</th>
                          <th className="px-4 py-3 font-medium text-center">إجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-400/10">
                        {filteredCustomers.map((c) => (
                          <tr
                            key={c.id}
                            className="transition-colors hover:bg-[#172C50]/60"
                          >
                            <td className="px-4 py-3">
                              <div className="font-semibold text-[#E6EEF8]">{c.customer_name}</div>
                              <div className="mt-0.5 text-[11px] text-[#6D84A5]">
                                <span className="font-mono text-[#E8C962]">{c.customer_code}</span>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span>{c.sector}</span>
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <div className={`font-semibold ${RISK_COLOR[c.caseData.risk_tier]}`}>
                                {RISK_LABEL[c.caseData.risk_tier]}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[#94A8C4]">
                                <span>{STATUS_LABEL[c.caseData.status] || c.caseData.status}</span>
                                {c.is_credit_blocked && (
                                  <>
                                    <span className="mx-1.5" aria-hidden="true">·</span>
                                    <span className="text-amber-300 font-medium">مجمد ائتمانياً</span>
                                  </>
                                )}
                              </div>
                            </td>
                            <td
                              className="px-3 py-3 font-mono text-sm font-semibold text-[#E6EEF8] tabular-nums"
                              dir="ltr"
                            >
                              {formatMoney(c.current_receivable, c.currency)}
                            </td>
                            <td
                              className="px-3 py-3 font-mono text-[#94A8C4] tabular-nums"
                              dir="ltr"
                            >
                              {formatMoney(c.credit_limit, c.currency)}
                            </td>
                            <td className="px-3 py-3 font-mono tabular-nums text-[#E6EEF8]">
                              {c.caseData.days_past_due} يوم
                            </td>
                            <td className="px-3 py-3 text-[#94A8C4]">
                              {formatDateAr(c.caseData.next_followup_date)}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => onOpenSettlement(c)}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#C9A227] px-3 text-xs font-bold text-[#0A192F] transition-colors hover:bg-[#DDB73D] whitespace-nowrap"
                                >
                                  <ArrowLeftRight className="h-3.5 w-3.5" />
                                  <span>تسوية</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenWhatsApp(c)}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-xs font-medium text-[#E6EEF8] transition-colors hover:border-emerald-400/50 whitespace-nowrap"
                                >
                                  <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />
                                  <span>واتساب</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {activeTab === 'ledger' && <LedgerAuditView ledger={ledger} barter={barter} />}

        {activeTab === 'ai-bridge' && (
          <AiRevenueBridge
            tenantSlug={tenant.slug}
            entries={aiEntries}
            allocations={aiAllocations}
            displayCurrency={displayCurrency}
            fxRates={fxRates}
            onPostEntry={onPostAiRevenue}
          />
        )}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar (56px height, keeping total sticky <= 15% of viewport) */}
      <nav
        aria-label="التنقل الرئيسي للهاتف"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-400/15 bg-[#0A192F]/95 backdrop-blur-md md:hidden pb-safe"
      >
        <div className="grid h-14 grid-cols-3">
          <button
            type="button"
            onClick={() => setActiveTab('customers')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              activeTab === 'customers' ? 'text-[#E8C962]' : 'text-[#94A8C4]'
            }`}
          >
            <Users className="h-5 w-5" />
            <span>العملاء</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              activeTab === 'ledger' ? 'text-[#E8C962]' : 'text-[#94A8C4]'
            }`}
          >
            <BookOpenCheck className="h-5 w-5" />
            <span>القيود</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ai-bridge')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              activeTab === 'ai-bridge' ? 'text-[#E8C962]' : 'text-[#94A8C4]'
            }`}
          >
            <Cpu className="h-5 w-5" />
            <span>جسر AI</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
