import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import {
  autoDetectColumnMapping,
  computeImportQualityReport,
  downloadMasterTemplateCsv,
  downloadTemplateFile,
  downloadUtf8BomCsv,
  IMPORT_FIELDS,
  normalizeImportRows,
  parseCustomerSpreadsheet,
  triggerJsonDownload,
  type ImportFieldKey,
  type ParsedSpreadsheet,
} from '../lib/importCustomers';
import {
  buildTenantJsonBackup,
  buildTenantMasterCsvExportRows,
  type UpsertMasterCustomerInput,
} from '../lib/localArLedger';
import { CURRENCY_META, formatMoney } from '../lib/currency';
import type { CurrencyCode } from '../types/erp';

interface ImportModalProps {
  tenantSlug: string;
  onClose: () => void;
  onCommitImport: (
    rows: UpsertMasterCustomerInput[],
  ) => Promise<{ inserted: number; updated: number; creditQuarantined: number; netSum: number }>;
}

const EMPTY_MAPPING: Record<ImportFieldKey, string> = {
  customer_name_ar: '',
  customer_name_en: '',
  phone_raw: '',
  address_text: '',
  credit_limit: '',
  opening_balance: '',
  customer_code: '',
  sector: '',
  currency: '',
  days_past_due: '',
  risk_tier: '',
};

export const ImportModal: React.FC<ImportModalProps> = ({
  tenantSlug,
  onClose,
  onCommitImport,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [parsed, setParsed] = useState<ParsedSpreadsheet | null>(null);
  const [mapping, setMapping] = useState<Record<ImportFieldKey, string>>(EMPTY_MAPPING);
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>('YER');
  const [previewMode, setPreviewMode] = useState<'all' | 'credit_quarantine' | 'missing_phone'>('all');
  const [showOptionalMapping, setShowOptionalMapping] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);

  const normalizedRows = useMemo(() => {
    if (!parsed) return [];
    return normalizeImportRows(parsed.rows, mapping, defaultCurrency);
  }, [parsed, mapping, defaultCurrency]);

  const quality = useMemo(() => computeImportQualityReport(normalizedRows), [normalizedRows]);

  const validRows = useMemo(
    () => normalizedRows.filter((r) => r.issues.length === 0),
    [normalizedRows],
  );

  const previewRows = useMemo(() => {
    if (previewMode === 'credit_quarantine') {
      return normalizedRows.filter((r) => r.balance_side === 'CREDIT_ADVANCE');
    }
    if (previewMode === 'missing_phone') {
      return normalizedRows.filter((r) => r.is_phone_missing);
    }
    return normalizedRows;
  }, [normalizedRows, previewMode]);

  const handleFileSelected = async (file: File) => {
    setErrorMsg(null);
    setPreviewMode('all');
    try {
      const sheet = await parseCustomerSpreadsheet(file);
      setParsed(sheet);
      setMapping(autoDetectColumnMapping(sheet.headers));
      if (sheet.detectedSchema === 'LEGACY_EN') {
        setShowOptionalMapping(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر قراءة الملف');
    }
  };

  const handleExportJsonBackup = async () => {
    const json = await buildTenantJsonBackup(tenantSlug);
    triggerJsonDownload(
      json,
      `medo_ar_backup_${tenantSlug}_${new Date().toISOString().slice(0, 10)}.json`,
    );
  };

  const handleExportMasterCsvBackup = async () => {
    const rows = await buildTenantMasterCsvExportRows(tenantSlug);
    downloadUtf8BomCsv(
      rows,
      `medo_ar_customers_utf8_${tenantSlug}_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  const handleCommit = async () => {
    if (!validRows.length) {
      setErrorMsg('لا توجد صفوف صالحة للاستيراد. تأكد من مطابقة عمود الاسم بالعربي والرصيد الافتتاحي.');
      return;
    }
    setCommitting(true);
    setErrorMsg(null);
    try {
      await onCommitImport(
        validRows.map((r) => ({
          customer_code: r.customer_code,
          is_derived_code: r.is_derived_code,
          customer_name_ar: r.customer_name_ar,
          customer_name_en: r.customer_name_en,
          sector: r.sector,
          phone_raw: r.phone_raw,
          phone_normalized: r.phone_normalized,
          address_text: r.address_text,
          currency: r.currency,
          is_derived_currency: r.is_derived_currency,
          credit_limit: r.credit_limit,
          opening_balance: r.opening_balance,
          balance_side: r.balance_side,
          days_past_due: r.days_past_due,
          risk_tier: r.risk_tier,
          is_aging_classified: r.is_aging_classified,
        })),
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل حفظ الصفوف المستوردة');
    } finally {
      setCommitting(false);
    }
  };

  const primaryFields = IMPORT_FIELDS.filter((f) => f.isMasterPrimary);
  const optionalFields = IMPORT_FIELDS.filter((f) => !f.isMasterPrimary);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="animate-modal-in flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl border border-slate-400/20 bg-[#112240] text-[#E6EEF8] shadow-2xl sm:rounded-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-400/15 px-5 py-4">
          <div className="min-w-0">
            <h2 id="import-modal-title" className="text-base font-bold">
              استيراد العملاء (قالب الماستر العربي / XLSX) وتقارير الجودة
            </h2>
            <p className="mt-0.5 text-xs text-[#94A8C4]">
              متوافق مع <span className="font-mono">customers_medo_13_12_2026.csv</span> والقالب الإنجليزي · يحفظ إشارة الرصيد الافتتاحي · تصدير UTF-8 مع BOM لـ Excel
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-[#94A8C4] hover:bg-white/5 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Templates & Exports Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadMasterTemplateCsv}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#C9A227]/45 bg-[#C9A227]/12 px-3 text-xs font-semibold text-[#E8C962] hover:bg-[#C9A227]/20"
            >
              <Download className="h-3.5 w-3.5" />
              <span>قالب الماستر العربي CSV (BOM)</span>
            </button>
            <button
              type="button"
              onClick={() => downloadTemplateFile('xlsx', 55)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-xs font-medium text-[#E6EEF8] hover:border-[#C9A227]/50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#C9A227]" />
              <span>قالب XLSX (55 صفاً)</span>
            </button>
            <button
              type="button"
              onClick={handleExportMasterCsvBackup}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-950/30 px-3 text-xs font-medium text-sky-200 hover:bg-sky-900/40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>تصدير CSV عربي (Excel)</span>
            </button>
            <button
              type="button"
              onClick={handleExportJsonBackup}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 text-xs font-medium text-emerald-300 hover:bg-emerald-900/40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>نسخة احتياطية JSON</span>
            </button>
          </div>

          {/* Upload Zone or Parsed Workflow */}
          {!parsed ? (
            <div
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) void handleFileSelected(file);
              }}
              className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#C9A227]/45 bg-[#0A192F]/70 px-6 py-10 text-center transition-colors hover:border-[#C9A227] hover:bg-[#0A192F]"
            >
              <Upload className="h-8 w-8 text-[#C9A227]" />
              <p className="mt-3 text-sm font-semibold text-[#E6EEF8]">
                اسحب ملف <span className="font-mono">customers_medo_13_12_2026.csv</span> أو أي ملف CSV / XLSX هنا
              </p>
              <p className="mt-1 max-w-xl text-xs text-[#94A8C4]">
                لا يُرفض أي صف بسبب فراغ «الاسم بالانجليزي» أو «العنوان» · تُعزل الأرصدة السالبة تلقائياً للمراجعة · تُوحد الهواتف اليمنية (+967 / 967 / 9 أرقام)
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileSelected(file);
                }}
              />
            </div>
          ) : (
            <div className="space-y-4">
              {/* File info + Batch Default Currency */}
              <div className="flex flex-col gap-3 rounded-lg border border-slate-400/15 bg-[#0A192F] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-xs">
                  <span className="font-semibold text-[#E6EEF8]">{parsed.fileName}</span>
                  <span className="mx-2 text-[#6D84A5]">·</span>
                  <span className="text-[#E8C962]">
                    {parsed.detectedSchema === 'MASTER_AR'
                      ? 'مخطط الماستر العربي'
                      : parsed.detectedSchema === 'LEGACY_EN'
                        ? 'مخطط القالب الإنجليزي'
                        : 'مخطط مخصص'}
                  </span>
                  <span className="mx-2 text-[#6D84A5]">·</span>
                  <button
                    type="button"
                    onClick={() => setParsed(null)}
                    className="font-medium text-sky-300 hover:underline"
                  >
                    استبدال الملف
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs shrink-0">
                  <label htmlFor="batch-currency-select" className="text-[#94A8C4] whitespace-nowrap">
                    العملة الافتراضية للدفعة:
                  </label>
                  <select
                    id="batch-currency-select"
                    value={defaultCurrency}
                    onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
                    className="min-h-[34px] rounded-md border border-slate-400/20 bg-[#112240] px-2.5 font-mono text-xs text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
                  >
                    {(['YER', 'SAR', 'USD'] as CurrencyCode[]).map((c) => (
                      <option key={c} value={c}>
                        {c} — {CURRENCY_META[c].labelAr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Pre-Import Quality Report */}
              <div className="rounded-xl border border-slate-400/15 bg-[#0A192F] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-[#E6EEF8]">تقرير الجودة والمطابقة قبل الاستيراد</h3>
                  <span className="text-[11px] text-[#94A8C4] tabular-nums">
                    صالح للاستيراد: <strong className="text-emerald-300">{quality.validRows}</strong> / {quality.totalRows}
                    {quality.blockedRows > 0 && (
                      <> · محجوب: <strong className="text-red-300">{quality.blockedRows}</strong></>
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6 text-xs">
                  <div className="rounded-lg border border-slate-400/10 bg-[#112240] p-2.5">
                    <div className="text-[11px] text-[#94A8C4]">إجمالي الصفوف</div>
                    <div className="mt-1 font-mono text-base font-semibold text-[#E6EEF8] tabular-nums">
                      {quality.totalRows.toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-400/10 bg-[#112240] p-2.5">
                    <div className="text-[11px] text-[#94A8C4]">غير صفرية</div>
                    <div className="mt-1 font-mono text-base font-semibold text-[#E8C962] tabular-nums">
                      {quality.nonZeroCount.toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-400/10 bg-[#112240] p-2.5">
                    <div className="text-[11px] text-[#94A8C4]">موجبة (مدين AR)</div>
                    <div className="mt-1 font-mono text-base font-semibold text-emerald-300 tabular-nums">
                      {quality.positiveCount.toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-400/10 bg-[#112240] p-2.5">
                    <div className="text-[11px] text-[#94A8C4]">سالبة (دائن / سلف)</div>
                    <div className="mt-1 font-mono text-base font-semibold text-sky-300 tabular-nums">
                      {quality.negativeCount.toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-400/10 bg-[#112240] p-2.5">
                    <div className="text-[11px] text-[#94A8C4]">هواتف مفقودة</div>
                    <div className="mt-1 font-mono text-base font-semibold text-amber-300 tabular-nums">
                      {quality.missingPhoneCount.toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-400/10 bg-[#112240] p-2.5">
                    <div className="text-[11px] text-[#94A8C4]">أسماء / أكواد مكررة</div>
                    <div className="mt-1 font-mono text-base font-semibold text-[#E6EEF8] tabular-nums">
                      {quality.duplicateNameCount} / {quality.duplicateCodeCount}
                    </div>
                  </div>
                </div>

                {/* Exact Net Reconciliation Strip */}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-slate-400/10 pt-2.5 text-xs">
                  <div>
                    <span className="text-[#94A8C4]">صافي الأرصدة: </span>
                    <span className="font-mono font-bold text-[#E8C962] tabular-nums" dir="ltr">
                      {quality.netSum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {defaultCurrency}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#94A8C4]">الموجب: </span>
                    <span className="font-mono text-emerald-300 tabular-nums" dir="ltr">
                      {quality.positiveSum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#94A8C4]">السالب: </span>
                    <span className="font-mono text-sky-300 tabular-nums" dir="ltr">
                      {quality.negativeSum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  {quality.autoCodeCount > 0 && (
                    <div className="text-[#94A8C4]">
                      أكواد مولدة تلقائياً: <span className="font-mono text-[#E6EEF8] tabular-nums">{quality.autoCodeCount}</span>
                    </div>
                  )}
                  {quality.unclassifiedCount > 0 && (
                    <div className="text-[#94A8C4]">
                      غير مصنف عمرياً: <span className="font-mono text-[#E6EEF8] tabular-nums">{quality.unclassifiedCount}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Primary Master Column Mapping */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#94A8C4]">مطابقة الأعمدة الأساسية (الماستر)</h3>
                  <button
                    type="button"
                    onClick={() => setShowOptionalMapping((v) => !v)}
                    className="text-[11px] font-medium text-[#E8C962] hover:underline"
                  >
                    {showOptionalMapping ? 'إخفاء الأعمدة الاختيارية' : 'عرض الأعمدة الاختيارية (الكود / العملة / العمر)'}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {primaryFields.map((field) => (
                    <div key={field.key}>
                      <label className="mb-1 block text-[11px] text-[#94A8C4]">
                        {field.labelAr}
                        {field.required && <span className="mr-1 text-[#C9A227]">*</span>}
                      </label>
                      <select
                        value={mapping[field.key]}
                        onChange={(e) =>
                          setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="min-h-[38px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-2.5 text-xs text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
                      >
                        <option value="">— غير مرتبط —</option>
                        {parsed.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                {showOptionalMapping && (
                  <div className="grid grid-cols-1 gap-2.5 pt-2 sm:grid-cols-3">
                    {optionalFields.map((field) => (
                      <div key={field.key}>
                        <label className="mb-1 block text-[11px] text-[#6D84A5]">{field.labelAr}</label>
                        <select
                          value={mapping[field.key]}
                          onChange={(e) =>
                            setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          className="min-h-[36px] w-full rounded-lg border border-slate-400/15 bg-[#0A192F] px-2.5 text-xs text-[#94A8C4] focus:border-[#C9A227] focus:outline-none"
                        >
                          <option value="">— افتراضي / اشتقاق تلقائي —</option>
                          {parsed.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Preview Segmented Tabs (Quarantine Negative Balances) */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-slate-400/15 bg-[#0A192F] p-1">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('all')}
                      className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        previewMode === 'all' ? 'bg-[#C9A227] text-[#0A192F]' : 'text-[#94A8C4] hover:text-white'
                      }`}
                    >
                      معاينة الكل ({normalizedRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('credit_quarantine')}
                      className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        previewMode === 'credit_quarantine'
                          ? 'bg-sky-500 text-[#0A192F]'
                          : 'text-[#94A8C4] hover:text-white'
                      }`}
                    >
                      أرصدة دائنة / سلف ({quality.negativeCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('missing_phone')}
                      className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        previewMode === 'missing_phone'
                          ? 'bg-amber-500 text-[#0A192F]'
                          : 'text-[#94A8C4] hover:text-white'
                      }`}
                    >
                      بدون هاتف ({quality.missingPhoneCount})
                    </button>
                  </div>
                  <span className="text-[11px] text-[#6D84A5]">
                    يُعرض أول 15 صفاً من {previewRows.length}
                  </span>
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-400/15 bg-[#0A192F]">
                  <table className="w-full min-w-[780px] border-collapse text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-400/15 text-[#94A8C4]">
                        <th className="px-3 py-2 font-medium">#</th>
                        <th className="px-3 py-2 font-medium">الكود</th>
                        <th className="px-3 py-2 font-medium">الاسم بالعربي</th>
                        <th className="px-3 py-2 font-medium">الهاتف الموحد</th>
                        <th className="px-3 py-2 font-medium">الرصيد الافتتاحي</th>
                        <th className="px-3 py-2 font-medium">الجانب</th>
                        <th className="px-3 py-2 font-medium">العمر / الفئة</th>
                        <th className="px-3 py-2 font-medium">ملاحظات الجودة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-400/10">
                      {previewRows.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-6 text-center text-[#6D84A5]">
                            لا توجد صفوف ضمن هذا التبويب.
                          </td>
                        </tr>
                      ) : (
                        previewRows.slice(0, 15).map((row) => (
                          <tr key={row.rowIndex} className="hover:bg-white/[0.02]">
                            <td className="px-3 py-2 font-mono text-[#6D84A5] tabular-nums">
                              {row.rowIndex}
                            </td>
                            <td className="px-3 py-2 font-mono text-[#E8C962]">
                              {row.customer_code}
                              {row.is_derived_code && (
                                <span className="mr-1 text-[10px] text-[#6D84A5]">(مولّد)</span>
                              )}
                            </td>
                            <td className="max-w-[200px] truncate px-3 py-2 text-[#E6EEF8]">
                              {row.customer_name_ar || '—'}
                              {row.customer_name_en && (
                                <div className="truncate text-[10px] text-[#6D84A5]" dir="ltr">
                                  {row.customer_name_en}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px]" dir="ltr">
                              {row.phone_normalized ? (
                                <span className="text-emerald-300">{row.phone_normalized}</span>
                              ) : (
                                <span className="text-amber-300">مفقود</span>
                              )}
                            </td>
                            <td
                              className={`px-3 py-2 font-mono font-semibold tabular-nums ${
                                row.opening_balance < 0
                                  ? 'text-sky-300'
                                  : row.opening_balance > 0
                                    ? 'text-[#E6EEF8]'
                                    : 'text-[#6D84A5]'
                              }`}
                              dir="ltr"
                            >
                              {formatMoney(row.opening_balance, row.currency)}
                            </td>
                            <td className="px-3 py-2 font-mono text-[10px] text-[#94A8C4]">
                              {row.balance_side}
                            </td>
                            <td className="px-3 py-2 text-[11px] text-[#94A8C4]">
                              {row.is_aging_classified ? `${row.risk_tier} (${row.days_past_due ?? 0}ي)` : 'UNCLASSIFIED'}
                            </td>
                            <td className="px-3 py-2 text-[11px]">
                              {row.issues.length > 0 ? (
                                <span className="text-red-300">{row.issues[0]}</span>
                              ) : row.balance_side === 'CREDIT_ADVANCE' ? (
                                <span className="text-sky-300">معزول للمراجعة</span>
                              ) : (
                                <span className="text-emerald-300">صالح</span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2.5 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-400/15 bg-[#0E1E36] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-[11px] text-[#6D84A5]">
            {parsed && quality.negativeCount > 0 && (
              <span>
                سيتم حفظ {quality.negativeCount} رصيد دائن/سلفة في تبويب «أرصدة دائنة / سلف للمراجعة» مع الحفاظ على صافي الرصيد الدقيق.
              </span>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg border border-slate-400/20 px-4 text-sm font-medium text-[#94A8C4] hover:bg-white/5 hover:text-white"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={!parsed || validRows.length === 0 || committing}
              onClick={handleCommit}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#C9A227] px-5 text-sm font-bold text-[#0A192F] transition-colors hover:bg-[#DDB73D] disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {committing ? 'جاري الاستيراد...' : `اعتماد استيراد (${validRows.length.toLocaleString('en-US')}) صف`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
