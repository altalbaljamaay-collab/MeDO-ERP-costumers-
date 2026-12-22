import React, { useState } from 'react';
import type { ArRecoveryLedgerEntry, BarterSettlement, SettlementType } from '../types/erp';
import { formatDateAr, formatMoney } from '../lib/currency';

interface LedgerAuditViewProps {
  ledger: ArRecoveryLedgerEntry[];
  barter: BarterSettlement[];
}

const TYPE_LABELS: Record<SettlementType, string> = {
  CASH_DISCOUNT: 'خصم نقدي',
  BARTER: 'مقايضة عينية',
  RECLASSIFY_DOUBTFUL: 'إعادة تصنيف',
  WRITE_OFF: 'إعدام دين',
};

export const LedgerAuditView: React.FC<LedgerAuditViewProps> = ({ ledger, barter }) => {
  const [subTab, setSubTab] = useState<'ledger' | 'barter'>('ledger');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  const filteredLedger =
    typeFilter === 'ALL' ? ledger : ledger.filter((r) => r.settlement_type === typeFilter);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit rounded-lg bg-[#112240] p-1 border border-slate-400/15">
          <button
            type="button"
            onClick={() => setSubTab('ledger')}
            className={`min-h-[38px] rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'ledger'
                ? 'bg-[#C9A227] text-[#0A192F]'
                : 'text-[#94A8C4] hover:text-[#E6EEF8]'
            }`}
          >
            دفتر القيود المزدوجة ({ledger.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('barter')}
            className={`min-h-[38px] rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'barter'
                ? 'bg-[#C9A227] text-[#0A192F]'
                : 'text-[#94A8C4] hover:text-[#E6EEF8]'
            }`}
          >
            المقايضات العينية ({barter.length})
          </button>
        </div>

        {subTab === 'ledger' && (
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="min-h-[40px] w-full rounded-lg border border-slate-400/20 bg-[#112240] px-3 text-xs text-[#E6EEF8] focus:border-[#C9A227] focus:outline-none sm:w-52"
          >
            <option value="ALL">كل أنواع التسويات</option>
            <option value="CASH_DISCOUNT">خصم نقدي</option>
            <option value="BARTER">مقايضة عينية</option>
            <option value="RECLASSIFY_DOUBTFUL">مشكوك فيها</option>
            <option value="WRITE_OFF">إعدام دين</option>
          </select>
        )}
      </div>

      {subTab === 'ledger' ? (
        <div className="fiori-surface overflow-hidden rounded-xl">
          {filteredLedger.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-[#94A8C4]">
              لا توجد قيود تسوية مطابقة للفلتر الحالي.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-400/15 bg-[#0E1E36] text-[#94A8C4]">
                    <th className="px-4 py-3 font-medium">العميل / التاريخ</th>
                    <th className="px-3 py-3 font-medium">نوع التسوية</th>
                    <th className="px-3 py-3 font-medium">إجمالي تخفيض الذمة</th>
                    <th className="px-3 py-3 font-medium">النقد / الخصم / المقايضة</th>
                    <th className="px-3 py-3 font-medium">سعر الصرف</th>
                    <th className="px-4 py-3 font-medium">الطرف المدين / الدائن</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-400/10">
                  {filteredLedger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#E6EEF8]">
                          {entry.customer_name || entry.customer_code || entry.customer_id}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#6D84A5]">
                          {entry.customer_code && (
                            <span className="font-mono text-[#E8C962]">{entry.customer_code}</span>
                          )}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{formatDateAr(entry.posted_at)}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-[#E6EEF8]">
                        {TYPE_LABELS[entry.settlement_type]}
                        {entry.discount_pct > 0 && (
                          <div className="font-mono text-[11px] text-[#E8C962] tabular-nums">
                            خصم {entry.discount_pct}%
                          </div>
                        )}
                      </td>
                      <td
                        className="px-3 py-3 font-mono font-semibold text-emerald-300 tabular-nums"
                        dir="ltr"
                      >
                        {formatMoney(entry.total_ar_reduction, entry.currency)}
                      </td>
                      <td className="px-3 py-3 text-[11px] text-[#94A8C4]">
                        {entry.cash_received > 0 && (
                          <div className="font-mono tabular-nums" dir="ltr">
                            Cash: {formatMoney(entry.cash_received, entry.currency)}
                          </div>
                        )}
                        {entry.discount_granted > 0 && (
                          <div className="font-mono text-[#E8C962] tabular-nums" dir="ltr">
                            Disc: {formatMoney(entry.discount_granted, entry.currency)}
                          </div>
                        )}
                        {entry.barter_value > 0 && (
                          <div className="font-mono text-sky-300 tabular-nums" dir="ltr">
                            Barter: {formatMoney(entry.barter_value, entry.currency)}
                          </div>
                        )}
                        {entry.cash_received === 0 && entry.barter_value === 0 && (
                          <span>تسوية دفترية</span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono text-[#94A8C4] tabular-nums" dir="ltr">
                        {entry.exchange_rate}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]" dir="ltr">
                        <div className="text-emerald-300/90">DR {entry.debit_account}</div>
                        <div className="text-[#94A8C4]">CR {entry.credit_account}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="fiori-surface overflow-hidden rounded-xl">
          {barter.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-[#94A8C4]">
              لم تُسجل أي مقايضات عينية لهذا المستأجر حتى الآن.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-400/15 bg-[#0E1E36] text-[#94A8C4]">
                    <th className="px-4 py-3 font-medium">العميل</th>
                    <th className="px-3 py-3 font-medium">فئة الأصل والوصف</th>
                    <th className="px-3 py-3 font-medium">الكمية</th>
                    <th className="px-3 py-3 font-medium">القيمة العادلة</th>
                    <th className="px-3 py-3 font-medium">المعادل بـ YER</th>
                    <th className="px-4 py-3 font-medium">التاريخ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-400/10">
                  {barter.map((b) => (
                    <tr key={b.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3 font-semibold text-[#E6EEF8]">
                        {b.customer_name || b.customer_id}
                      </td>
                      <td className="px-3 py-3">
                        <div className="text-[#E6EEF8]">{b.asset_category}</div>
                        <div className="mt-0.5 text-[11px] text-[#6D84A5]">{b.asset_description}</div>
                      </td>
                      <td className="px-3 py-3 font-mono text-[#94A8C4] tabular-nums">
                        {b.quantity} {b.unit_label}
                      </td>
                      <td className="px-3 py-3 font-mono font-semibold text-[#E8C962] tabular-nums" dir="ltr">
                        {formatMoney(b.agreed_fair_value, b.currency)}
                      </td>
                      <td className="px-3 py-3 font-mono text-[#94A8C4] tabular-nums" dir="ltr">
                        {formatMoney(b.base_yer_value, 'YER')}
                      </td>
                      <td className="px-4 py-3 text-[#6D84A5]">{formatDateAr(b.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
