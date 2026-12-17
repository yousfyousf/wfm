import React, { useEffect, useRef, useState } from 'react';

/**
 * قسم قابل للفتح/الغلق بأنيميشن ناعم نزولاً وطلوعاً (ارتفاع + شفافية +
 * انزلاق خفيف) باستخدام grid-template-rows. المحتوى يبقى مركّباً أثناء
 * الغلق حتى تنتهي الحركة ثم يُفك، فلا قفزات مفاجئة في أي اتجاه.
 * يحترم prefers-reduced-motion ووضع الأجهزة الضعيفة عبر CSS.
 */
export const Collapsible: React.FC<{
  open: boolean;
  children: React.ReactNode;
  className?: string;
  testId?: string;
}> = ({ open, children, className, testId }) => {
  const [rendered, setRendered] = useState(open);
  const [expanded, setExpanded] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (open) {
      setRendered(true);
      // إطار واحد بالحالة المغلقة ثم التوسيع حتى تعمل الحركة من الصفر
      const raf = window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => setExpanded(true))
      );
      return () => window.cancelAnimationFrame(raf);
    }
    setExpanded(false);
    timerRef.current = window.setTimeout(() => setRendered(false), 320);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [open]);

  if (!rendered) return null;
  return (
    <div
      data-testid={testId}
      data-open={expanded ? 'true' : 'false'}
      aria-hidden={!expanded}
      className={`wfm-collapse ${expanded ? 'wfm-collapse-open' : ''} ${className || ''}`}
    >
      <div className="wfm-collapse-inner">{children}</div>
    </div>
  );
};
