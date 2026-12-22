import React, { useEffect, useState } from 'react';
import { CalendarCheck, Check, Copy, ExternalLink, MessageCircle, X } from 'lucide-react';
import type { CaseStatus, CustomerWithCase } from '../types/erp';
import {
  buildWhatsappUrl,
  renderTemplateMessage,
  WHATSAPP_TEMPLATES,
} from '../lib/whatsappTemplates';

interface WhatsAppDrawerProps {
  customer: CustomerWithCase | null;
  companyName: string;
  onClose: () => void;
  onLogFollowup: (
    customerId: string,
    templateId: string,
    nextFollowupDate: string,
    status?: CaseStatus,
  ) => Promise<void>;
}

export const WhatsAppDrawer: React.FC<WhatsAppDrawerProps> = ({
  customer,
  companyName,
  onClose,
  onLogFollowup,
}) => {
  const [selectedId, setSelectedId] = useState<string>(WHATSAPP_TEMPLATES[0].id);
  const [discountPct, setDiscountPct] = useState<number>(4);
  const [followupDate, setFollowupDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  });
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (customer?.caseData.last_template_id) {
      const exists = WHATSAPP_TEMPLATES.some((t) => t.id === customer.caseData.last_template_id);
      if (exists) setSelectedId(customer.caseData.last_template_id);
    }
  }, [customer]);

  if (!customer) return null;

  const template = WHATSAPP_TEMPLATES.find((t) => t.id === selectedId) || WHATSAPP_TEMPLATES[0];
  const message = renderTemplateMessage(template, customer, companyName, discountPct);
  const normalizedPhone = (customer.phone_normalized || customer.phone || '').trim();
  const hasPhone = normalizedPhone.length >= 7;
  const whatsappUrl = hasPhone ? buildWhatsappUrl(normalizedPhone, message) : '#';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback
    }
  };

  const handleSaveFollowup = async () => {
    setSaving(true);
    try {
      const statusMap: Record<string, CaseStatus> = {
        barter_offer: 'BARTER_PENDING',
        conditional_schedule: 'SCHEDULED',
        final_notice: 'NEGOTIATING',
      };
      await onLogFollowup(customer.id, template.id, followupDate, statusMap[template.id]);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-stretch sm:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="قوالب التفاوض عبر واتساب"
    >
      <div className="animate-modal-in flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-400/20 bg-[#112240] text-[#E6EEF8] shadow-2xl sm:h-full sm:max-h-full sm:rounded-none sm:border-r">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-400/15 px-5 py-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <MessageCircle className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="truncate">التفاوض والتحصيل — واتساب</span>
            </h2>
            <p className="mt-0.5 truncate text-xs text-[#94A8C4]">
              {customer.customer_name_ar || customer.customer_name}
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono" dir="ltr">
                {hasPhone ? normalizedPhone : 'رقم الهاتف مفقود'}
              </span>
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {!hasPhone && (
            <div className="rounded-lg border border-amber-400/40 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-200">
              لا يوجد رقم هاتف موحد (<span className="font-mono">phone_normalized</span>) لهذا العميل. تم تعطيل الإرسال المباشر عبر واتساب — يمكنك نسخ الرسالة أو تحديث رقم الهاتف أولاً.
            </div>
          )}

          {/* Template Selector */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#94A8C4]">اختر قالب التفاوض</span>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {WHATSAPP_TEMPLATES.map((tpl) => {
                const active = tpl.id === selectedId;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedId(tpl.id)}
                    className={`min-h-[48px] rounded-lg border px-3 py-2 text-start transition-colors ${
                      active
                        ? 'border-[#C9A227] bg-[#C9A227]/12 text-[#E6EEF8]'
                        : 'border-slate-400/15 bg-[#0A192F] text-[#94A8C4] hover:border-slate-400/35 hover:text-[#E6EEF8]'
                    }`}
                  >
                    <div className="text-xs font-semibold">{tpl.shortLabel}</div>
                    <div className="mt-0.5 text-[11px] opacity-75">{tpl.toneLabel}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Discount percentage selector for Cash Discount template */}
          {template.id === 'cash_discount' && (
            <div className="rounded-lg border border-slate-400/15 bg-[#0A192F] p-3">
              <div className="flex items-center justify-between text-xs text-[#94A8C4]">
                <span>نسبة الخصم النقدي المعروض (3% – 5% موصى بها)</span>
                <span className="font-mono font-semibold text-[#E8C962] tabular-nums">{discountPct}%</span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                {[3, 4, 5, 8, 10].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setDiscountPct(pct)}
                    className={`min-h-[36px] flex-1 rounded-md font-mono text-xs font-semibold transition-colors ${
                      discountPct === pct
                        ? 'bg-[#C9A227] text-[#0A192F]'
                        : 'bg-[#112240] text-[#94A8C4] hover:text-white'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Message Preview */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-[#94A8C4]">نص الرسالة الجاهز</span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#E8C962] hover:text-[#F5DC86]"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
              </button>
            </div>
            <div className="whitespace-pre-wrap rounded-lg border border-slate-400/15 bg-[#0A192F] p-3.5 text-sm leading-relaxed text-[#E6EEF8]">
              {message}
            </div>
          </div>

          {/* Schedule Next Follow-up */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#94A8C4]">
              تاريخ المتابعة القادمة (يُحدّث سجل القضية)
            </label>
            <input
              type="date"
              value={followupDate}
              onChange={(e) => setFollowupDate(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-400/20 bg-[#0A192F] px-3 font-mono text-sm text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none"
            />
          </div>
        </div>

        {/* Sticky Actions */}
        <div className="flex flex-col gap-2 border-t border-slate-400/15 bg-[#0E1E36] px-5 py-3.5 sm:flex-row">
          {hasPhone ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-bold text-white transition-colors hover:bg-emerald-500"
            >
              <ExternalLink className="h-4 w-4" />
              <span>فتح في واتساب</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex min-h-[44px] flex-1 cursor-not-allowed items-center justify-center gap-2 rounded-lg bg-slate-700/60 px-4 text-sm font-semibold text-slate-400"
            >
              <MessageCircle className="h-4 w-4" />
              <span>رقم الهاتف مفقود</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleSaveFollowup}
            disabled={saving}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#C9A227] px-4 text-sm font-bold text-[#0A192F] transition-colors hover:bg-[#DDB73D] disabled:opacity-60"
          >
            <CalendarCheck className="h-4 w-4" />
            <span>{saving ? 'جاري التسجيل...' : 'توثيق المتابعة'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
