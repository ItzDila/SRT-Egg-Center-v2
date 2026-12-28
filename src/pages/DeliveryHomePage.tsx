import { useState } from 'react'
import { ChevronRight, ClipboardList, PlusCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { NewDeliveryModal } from '../components/NewDeliveryModal'

export function DeliveryHomePage() {
  const [newOpen, setNewOpen] = useState(false)

  return (
    <section className="space-y-4">
      <div className="border-b-4 border-brand-400 pb-3">
        <h1 className="text-2xl font-bold text-brand-950 dark:text-white">Morning Delivery</h1>
        <p className="text-sm text-brand-900/80 dark:text-slate-300">Record a shop delivery or check your list</p>
      </div>

      <button
        type="button"
        onClick={() => setNewOpen(true)}
        className="flex min-h-20 w-full items-center justify-center gap-3 rounded-2xl bg-emerald-800 px-6 py-5 text-xl font-bold text-white shadow-sm transition-transform active:scale-[0.99]"
      >
        <PlusCircle className="h-7 w-7" aria-hidden="true" />
        <span>New delivery</span>
      </button>

      <Link
        to="/delivery/mine"
        aria-label="My deliveries"
        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-brand-900/20 bg-white px-4 py-4 text-brand-950 shadow-xs transition-transform active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-800 dark:bg-slate-800 dark:text-brand-300">
            <ClipboardList className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 text-left">
            <span className="block text-lg font-bold">My deliveries</span>
            <span className="block text-sm font-normal text-brand-900/75 dark:text-slate-300">
              View, download, or share your delivery notes
            </span>
          </span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-brand-900/40 dark:text-slate-500" aria-hidden="true" />
      </Link>

      <p className="rounded-2xl border border-brand-900/10 bg-white p-4 text-sm text-brand-900/80 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
        An internet connection is needed to save a delivery. If the signal drops, wait until it returns and
        try again. A delivery is saved only when you see the success screen.
      </p>

      {newOpen && <NewDeliveryModal onClose={() => setNewOpen(false)} />}
    </section>
  )
}
