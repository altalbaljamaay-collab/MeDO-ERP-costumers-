import type { CustomerWithCase, WhatsappTemplate } from '../types/erp';
import { CURRENCY_META, formatMoney } from './currency';

export const WHATSAPP_TEMPLATES: WhatsappTemplate[] = [
  {
    id: 'firm_reminder',
    title: 'تذكير حازم بالاستحقاق',
    shortLabel: 'تذكير حازم',
    toneLabel: 'رسمي ومباشر',
    description: 'مطالبة مهنية بالمديونية المتأخرة مع طلب تحديد موعد السداد خلال 48 ساعة.',
    buildMessage: (ctx) =>
      [
        `الأخوة الأفاضل / ${ctx.customerName} المحترمين`,
        `تحية طيبة من ${ctx.companyName}.`,
        ``,
        `نود تذكيركم بأن رصيد حسابكم المستحق رقم (${ctx.customerCode}) بلغ ${ctx.overdueAmount} وقد تجاوز تاريخ الاستحقاق المتفق عليه.`,
        `نأمل منكم تحويل المبلغ أو موافاتنا بجدول سداد مؤكد خلال ٤٨ ساعة عمل حفاظاً على استمرارية التعاون التجاري بيننا.`,
        ``,
        `مع خالص التقدير،`,
        `إدارة التحصيل والذمم المدينة`,
      ].join('\n'),
  },
  {
    id: 'conditional_schedule',
    title: 'جدولة مشروطة بتجميد الآجل',
    shortLabel: 'جدولة مشروطة',
    toneLabel: 'حماية ائتمانية',
    description: 'إتاحة تقسيط المديونية القديمة مع إيقاف البيع الآجل للطلبات الجديدة حتى الانتظام.',
    buildMessage: (ctx) =>
      [
        `الأخوة / ${ctx.customerName} المحترمين`,
        `بالإشارة إلى حسابكم رقم (${ctx.customerCode}) البالغ رصيده المتأخر ${ctx.overdueAmount}:`,
        ``,
        `حرصاً على استمرار العلاقة التجارية، يمكننا الموافقة على جدولة المديونية المتأخرة على ٣ دفعات منتظمة، وذلك بشرط الالتزام بالآتي:`,
        `١. سداد دفعة أولى عاجلة لإثبات الجدية.`,
        `٢. تجميد السقف الآجل للطلبات الجديدة مؤقتاً (يكون التوريد الجديد نقداً فقط) حتى سداد كامل الرصيد المتأخر.`,
        ``,
        `يرجى الرد لتأكيد الموافقة وتثبيت مواعيد الدفعات.`,
      ].join('\n'),
  },
  {
    id: 'barter_offer',
    title: 'عرض مقايضة عينية',
    shortLabel: 'عرض مقايضة',
    toneLabel: 'حل بديل مرن',
    description: 'مقترح إغلاق جزء أو كامل المديونية عبر استلام بضائع أو محاصيل أو أصول بسعرها العادل.',
    buildMessage: (ctx) =>
      [
        `الأخوة / ${ctx.customerName} المحترمين`,
        `تحية طيبة،`,
        ``,
        `تقديراً للظروف السوقية الحالية ورغبةً في تسهيل تصفية رصيدكم المستحق (${ctx.overdueAmount}) للحساب (${ctx.customerCode})، نقترح تسوية المبلغ أو جزء منه عبر نظام المقايضة العينية (استلام بضائع، محاصيل، مواد خام، أو أصول مقيمة بالسعر العادل في السوق).`,
        ``,
        `في حال وجود أصناف متوفرة لديكم للمقايضة، يرجى تزويدنا بقائمة الأصناف والكميات لتحديد موعد لجنة التقييم.`,
      ].join('\n'),
  },
  {
    id: 'cash_discount',
    title: 'عرض خصم نقدي معجل (3–5%)',
    shortLabel: 'خصم نقدي',
    toneLabel: 'تحفيز فوري',
    defaultDiscountPct: 4,
    description: 'منح خصم تسوية نقدية فورية (3% إلى 5% قابلة للتعديل) مقابل إغلاق الرصيد خلال 72 ساعة.',
    buildMessage: (ctx) =>
      [
        `الأخوة / ${ctx.customerName} المحترمين`,
        `عرض تسوية استثنائي ومحدود المدة لحسابكم (${ctx.customerCode}):`,
        ``,
        `في حال السداد النقدي الكامل للرصيد المستحق البالغ ${ctx.overdueAmount} خلال ٧٢ ساعة من تاريخ هذه الرسالة، يسرنا منحكم خصم سداد معجل بنسبة ${ctx.discountPct}% ليصبح صافي المبلغ المطلوب للإغلاق: ${ctx.discountedTotal} فقط.`,
        ``,
        `هذا العرض صالح لمدة ٣ أيام عمل ويسقط تلقائياً بعد انتهائها.`,
      ].join('\n'),
  },
  {
    id: 'final_notice',
    title: 'إشعار نهائي قبل الإجراءات',
    shortLabel: 'إشعار نهائي',
    toneLabel: 'تصعيد رسمي',
    description: 'إنذار أخير قبل إعادة التصنيف كديون متعثرة وتحويل الملف للإدارة القانونية.',
    buildMessage: (ctx) =>
      [
        `إشعار نهائي — ${ctx.customerName}`,
        `رقم الحساب: (${ctx.customerCode}) | المبلغ المستحق: ${ctx.overdueAmount}`,
        ``,
        `رغم الإشعارات السابقة، لا يزال رصيدكم المتأخر قائماً دون تسوية أو التزام فعلي. نفيدكم بأنه تم إيقاف التسهيلات الائتمانية بالكامل، وسيتم خلال ٥ أيام عمل إعادة تصنيف الحساب وتحويل الملف إلى الإدارة القانونية والمحاسبية المختصة ما لم يتم السداد أو التواصل العاجل لتسوية نهائية.`,
        ``,
        `${ctx.companyName} — إدارة التحصيل`,
      ].join('\n'),
  },
];

export function buildWhatsappUrl(phone: string, message: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function renderTemplateMessage(
  template: WhatsappTemplate,
  customer: CustomerWithCase,
  companyName: string,
  discountPct = template.defaultDiscountPct ?? 4,
): string {
  const safeDiscount = Math.max(0, Math.min(15, discountPct));
  const discountedAmount = customer.caseData.overdue_balance * (1 - safeDiscount / 100);
  return template.buildMessage({
    customerName: customer.customer_name,
    customerCode: customer.customer_code,
    overdueAmount: formatMoney(customer.caseData.overdue_balance, customer.currency),
    currencyLabel: CURRENCY_META[customer.currency].labelAr,
    discountPct: safeDiscount,
    discountedTotal: formatMoney(discountedAmount, customer.currency),
    companyName,
  });
}
