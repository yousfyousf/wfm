import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, ClipboardCheck } from 'lucide-react';
import { CURRENT_APP_VERSION } from '../utils/operatorProfile';

interface SplashScreenProps {
  visible: boolean;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ visible }) => {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="app-splash-screen"
          data-testid="app-splash-screen"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.35, ease: 'easeOut' } }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-gradient-to-br from-[#0F233C] via-[#1E3A5F] to-[#132944] text-white px-6 select-none"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.88, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col items-center text-center max-w-md space-y-5"
          >
            <div className="relative">
              <motion.div
                animate={{ scale: [1, 1.06, 1] }}
                transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                className="w-20 h-20 rounded-2xl bg-white/10 border border-white/25 backdrop-blur-md flex items-center justify-center shadow-2xl"
              >
                <ClipboardCheck className="w-10 h-10 text-sky-300" aria-hidden="true" />
              </motion.div>
              <span className="absolute -bottom-1.5 -left-1.5 w-7 h-7 rounded-full bg-emerald-500 border-2 border-[#1E3A5F] flex items-center justify-center shadow-md">
                <CheckCircle2 className="w-4 h-4 text-white" aria-hidden="true" />
              </span>
            </div>

            <div className="space-y-1.5">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                نظام متابعة البلاغات الميدانية
              </h1>
              <p className="text-xs sm:text-sm text-sky-100/85">
                مرحباً بك — جاري تجهيز لوحة متابعة البلاغات...
              </p>
            </div>

            <div className="w-48 h-1.5 rounded-full bg-white/15 overflow-hidden">
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '100%' }}
                transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
                className="w-1/2 h-full rounded-full bg-gradient-to-r from-sky-400 via-emerald-400 to-sky-400"
              />
            </div>

            <span className="text-[11px] font-mono-num text-sky-200/75">
              الإصدار v{CURRENT_APP_VERSION}
            </span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
