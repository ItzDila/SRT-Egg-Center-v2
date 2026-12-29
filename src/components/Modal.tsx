import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { X } from 'lucide-react'

export function Modal({
  title,
  onClose,
  children,
  centered = false,
  closeOnBackdrop = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  centered?: boolean
  closeOnBackdrop?: boolean
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => { if (closeOnBackdrop && event.target === event.currentTarget) onClose() }}
      onTouchStart={(event) => { if (closeOnBackdrop && event.target === event.currentTarget) onClose() }}
      style={centered ? { alignItems: 'center', justifyContent: 'center', padding: '16px' } : undefined}
      className={`modal-overlay fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4 ${centered ? 'modal-centered' : ''}`}
    >
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 14, scale: 0.98 }}
        transition={{ duration: 0.16 }}
        style={centered ? { display: 'block', width: 'min(512px, 100%)', height: 'auto', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', borderRadius: '16px', padding: '16px' } : undefined}
        className="modal-panel max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-brand-900/15 bg-white p-5 shadow-xl sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="modal-header mb-4 flex items-center justify-between gap-3 border-b border-brand-900/10 pb-3 dark:border-slate-800">
          <h2 className="text-xl font-bold text-brand-950 dark:text-white">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-brand-900/20 bg-brand-50 text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  )
}
