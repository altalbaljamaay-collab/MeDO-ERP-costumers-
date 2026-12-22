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
  buildSampleBatchRows,
  downloadTemplateFile,
  IMPORT_FIELDS,
  normalizeImportRows,
  parseCustomerSpreadsheet,
  triggerJsonDownload,
  type ImportFieldKey,
  type ParsedSpreadsheet,
} from '../lib/importCustomers';
import { buildTenantJsonBackup } from '../lib/localArLedger';
import type { CurrencyCode, RiskTier } from '../types/erp';

interface ImportModalProps {
  tenantSlug: string;
  onClose: () => void;
  onCommitImport: (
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
  ) => Promise<{ inserted: number; updated: number }>;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  tenantSlug,
  onClose,
  onCommitImport,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [parsed, setParsed] = useState<ParsedSpreadsheet | null>(null);
  const [mapping, setMapping] = useState<Record<ImportFieldKey, string>>({
    customer_code: '',
    customer_name: '',
    sector: '',
    phone: '',
    currency: '',
    credit_limit: '',
    current_receivable: '',
    days_past_due: '',
    risk_tier: '',
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);

  const normalizedRows = useMemo(() => {
    if (!parsed) return [];
    return normalizeImportRows(parsed.rows, mapping);
  }, [parsed, mapping]);

  const validRows = useMemo(
    () =>
      normalizedRows.filter(
        (r) =>
          !r.isDuplicate &&
          r.customer_code &&
          r.customer_name &&
          r.current_receivable >= 0 &&
          r.credit_limit >= 0,
      ),
    [normalizedRows],
  );

  const issueCount = normalizedRows.length - validRows.length;

  const handleFileSelected = async (file: File) => {
    setErrorMsg(null);
    try {
      const sheet = await parseCustomerSpreadsheet(file);
      setParsed(sheet);
      setMapping(autoDetectColumnMapping(sheet.headers));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر قراءة الملف');
    }
  };

  const handleLoadSample55 = () => {
    setErrorMsg(null);
    const rows = buildSampleBatchRows(55);
    const headers = Object.keys(rows[0]);
    setParsed({
      headers,
      rows,
      fileName: 'sample_55_customers.xlsx (معاينة جاهزة)',
    });
    setMapping(autoDetectColumnMapping(headers));
  };

  const handleExportJsonBackup = async () => {
    const json = await buildTenantJsonBackup(tenantSlug);
    triggerJsonDownload(json, `medo_ar_backup_${tenantSlug}_${new Date().toISOString().slice(0, 10)}.json`);
  };

  const handleCommit = async () => {
    if (!validRows.length) {
      setErrorMsg('لا توجد صفوف صالحة للاستيراد. تأكد من مطابقة أعمدة الرمز والاسم والرصيد.');
      return;
    }
    setCommitting(true);
    setErrorMsg(null);
    try {
      await onCommitImport(
        validRows.map((r) => ({
          customer_code: r.customer_code,
          customer_name: r.customer_name,
          sector: r.sector,
          phone: r.phone,
          currency: r.currency,
          credit_limit: r.credit_limit,
          current_receivable: r.current_receivable,
          days_past_due: r.days_past_due,
          risk_tier: r.risk_tier,
        })),
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل حفظ الصفوف المستوردة');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="animate-modal-in flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border border-slate-400/20 bg-[#112240] text-[#E6EEF8] shadow-2xl sm:rounded-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-400/15 px-5 py-4">
          <div>
            <h2 id="import-modal-title" className="text-base font-bold">
              استيراد العملاء (CSV / XLSX) والنسخ الاحتياطي
            </h2>
            <p className="mt-0.5 text-xs text-[#94A8C4]">
              تنظيف تلقائي للأرقام العربية والفواصل · فحص تكرار رمز العميل · مطابقة الأعمدة قبل الحفظ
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

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Quick Template & Backup Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadTemplateFile('xlsx', 55)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-xs font-medium text-[#E6EEF8] hover:border-[#C9A227]/50"
            >
              <Download className="h-3.5 w-3.5 text-[#C9A227]" />
              <span>تحميل قالب XLSX (55 عميلاً)</span>
            </button>
            <button
              type="button"
              onClick={() => downloadTemplateFile('csv', 55)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 text-xs font-medium text-[#E6EEF8] hover:border-[#C9A227]/50"
            >
              <Download className="h-3.5 w-3.5 text-[#C9A227]" />
              <span>تحميل قالب CSV</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSample55}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#C9A227]/40 bg-[#C9A227]/12 px-3 text-xs font-semibold text-[#E8C962] hover:bg-[#C9A227]/20"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>معاينة دفعة اختبار (55 صفاً)</span>
            </button>
            <button
              type="button"
              onClick={handleExportJsonBackup}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 text-xs font-medium text-emerald-300 hover:bg-emerald-900/40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>تصدير نسخة احتياطية JSON</span>
            </button>
          </div>

          {/* Upload Zone */}
          {!parsed ? (
            <div
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) handleFileSelected(file);
              }}
              className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#C9A227]/45 bg-[#0A192F]/70 px-6 py-10 text-center transition-colors hover:border-[#C9A227] hover:bg-[#0A192F]"
            >
              <Upload className="h-8 w-8 text-[#C9A227]" />
              <p className="mt-3 text-sm font-semibold text-[#E6EEF8]">
                اسحب ملف CSV أو XLSX / XLS هنا أو اضغط للاختيار
              </p>
              <p className="mt-1 text-xs text-[#94A8C4]">
                يدعم أسماء الأعمدة العربية والإنجليزية والأرقام الشرقية (٠-٩)
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileSelected(file);
                }}
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-400/15 bg-[#0A192F] px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="font-semibold text-[#E6EEF8]">{parsed.fileName}</span>
                  <span className="mx-2 text-[#6D84A5]">·</span>
                  <span className="text-emerald-300 tabular-nums">{validRows.length} صف صالح</span>
                  {issueCount > 0 && (
                    <>
                      <span className="mx-2 text-[#6D84A5]">·</span>
                      <span className="text-amber-300 tabular-nums">{issueCount} صف يحتاج مراجعة</span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setParsed(null)}
                  className="font-medium text-[#E8C962] hover:underline"
                >
                  اختيار ملف آخر
                </button>
              </div>

              {/* Column Mapping Grid */}
              <div>
                <h3 className="mb-2 text-xs font-semibold text-[#94A8C4]">مطابقة الأعمدة</h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {IMPORT_FIELDS.map((field) => (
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
              </div>

              {/* Preview Table */}
              <div>
                <h3 className="mb-2 text-xs font-semibold text-[#94A8C4]">
                  معاينة البيانات بعد التنظيف (أول 12 صفاً من {normalizedRows.length})
                </h3>
                <div className="overflow-x-auto rounded-lg border border-slate-400/15 bg-[#0A192F]">
                  <table className="w-full min-w-[640px] border-collapse text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-400/15 text-[#94A8C4]">
                        <th className="px-3 py-2 font-medium">#</th>
                        <th className="px-3 py-2 font-medium">الرمز</th>
                        <th className="px-3 py-2 font-medium">اسم العميل</th>
                        <th className="px-3 py-2 font-medium">العملة</th>
                        <th className="px-3 py-2 font-medium">الرصيد</th>
                        <th className="px-3 py-2 font-medium">السقف</th>
                        <th className="px-3 py-2 font-medium">الفئة</th>
                        <th className="px-3 py-2 font-medium">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-400/10">
                      {normalizedRows.slice(0, 12).map((row) => (
                        <tr key={row.rowIndex} className="hover:bg-white/[0.02]">
                          <td className="px-3 py-2 font-mono text-[#6D84A5] tabular-nums">{row.rowIndex}</td>
                          <td className="px-3 py-2 font-mono text-[#E8C962]">{row.customer_code || '—'}</td>
                          <td className="max-w-[200px] truncate px-3 py-2 text-[#E6EEF8]">{row.customer_name || '—'}</td>
                          <td className="px-3 py-2 font-mono text-[#94A8C4]">{row.currency}</td>
                          <td className="px-3 py-2 font-mono tabular-nums text-[#E6EEF8]" dir="ltr">
                            {row.current_receivable.toLocaleString('en-US')}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-[#94A8C4]" dir="ltr">
                            {row.credit_limit.toLocaleString('en-US')}
                          </td>
                          <td className="px-3 py-2 font-mono text-[#E6EEF8]">{row.risk_tier}</td>
                          <td className="px-3 py-2">
                            {row.issues.length === 0 ? (
                              <span className="text-emerald-300">صالح</span>
                            ) : (
                              <span className="text-amber-300">{row.issues[0]}</span>
                            )}
                          </td>
                        </tr>
                      ))}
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
        <div className="flex flex-col-reverse gap-2 border-t border-slate-400/15 bg-[#0E1E36] px-5 py-3.5 sm:flex-row sm:justify-end">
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
              {committing ? 'جاري الاستيراد...' : `اعتماد استيراد (${validRows.length}) صف`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
