import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#C9A227]/40 bg-[#C9A227]/12 px-3 py-1.5 text-xs font-semibold text-[#E8C962] transition-colors hover:bg-[#C9A227]/20 whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-400/20 bg-[#112240] px-3 py-1.5 text-xs font-medium text-[#E6EEF8] transition-colors hover:border-[#C9A227]/40 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5 shrink-0 text-[#C9A227]" />
          <span>تثبيت iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="animate-modal-in w-full max-w-sm rounded-xl border border-slate-400/20 bg-[#112240] p-5 text-[#E6EEF8] shadow-2xl">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-bold">تثبيت ميدو ارب على iPhone</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="إغلاق"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#94A8C4] hover:bg-white/5 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#94A8C4]">
                ١. اضغط على زر <strong className="text-[#E6EEF8]">مشاركة (Share)</strong> في شريط متصفح Safari.
                <br />
                ٢. اختر <strong className="text-[#E6EEF8]">إضافة إلى الشاشة الرئيسية</strong> ليعمل النظام دون إنترنت.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 min-h-[42px] w-full rounded-lg bg-[#C9A227] text-sm font-semibold text-[#0A192F] transition-colors hover:bg-[#DDB73D]"
              >
                حسناً
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
