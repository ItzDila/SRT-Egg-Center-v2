import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CircleHelp } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { translate, useLanguage } from '../context/LanguageContext'
import { X } from 'lucide-react'

type HelpTopic = { title: string; intro: string; steps: string[] }

const topics: Array<{ matches: (path: string) => boolean; help: HelpTopic }> = [
  { matches: (p) => p.startsWith('/owner/stats'), help: { title: 'Stats help', intro: 'Review sales, costs, stock value, collections, and overdue balances for a date range.', steps: ['Choose Today, Week, Month, or Custom.', 'Read the summary cards and product/customer breakdowns.', 'Use Download CSV to save the displayed date range. Voided records are excluded.'] } },
  { matches: (p) => p.startsWith('/owner/deliver'), help: { title: 'Deliveries help', intro: 'Record and review customer deliveries.', steps: ['Use New delivery, choose the customer, enter quantities, and review the balance before saving.', 'Eggs use 30 per tray plus loose eggs; oils use litres.', 'Open a delivery card to download/share its note. Owners can void completed deliveries with a reason.'] } },
  { matches: (p) => p.startsWith('/delivery/mine'), help: { title: 'Delivery history help', intro: 'Find deliveries recorded by your account.', steps: ['Search or filter the list.', 'Open a delivery card to download or share its note.', 'If a delivery is missing, refresh after checking your connection.'] } },
  { matches: (p) => p.startsWith('/delivery'), help: { title: 'Delivery help', intro: 'Create a delivery and review your own delivery history.', steps: ['Tap New delivery and select a shop.', 'Enter eggs as trays and loose eggs, or oil in litres.', 'Review the amount and balance, then save. Wait for the success screen before starting another delivery.'] } },
  { matches: (p) => p.startsWith('/owner/collect'), help: { title: 'Collections help', intro: 'Record customer payments and review payment history.', steps: ['Choose a shop with an outstanding balance.', 'Enter an amount no greater than the amount due and select the payment method.', 'Review and save. Use the history tab to download or share a receipt.'] } },
  { matches: (p) => p.startsWith('/owner/stock'), help: { title: 'Stock help', intro: 'Manage product quantities, costs, prices, and stock history.', steps: ['Use Opening stock once for inventory already on hand.', 'Use Add purchase for new stock and enter quantity plus unit cost.', 'Use Adjust for counted differences, breakage, or spoilage. Eggs are counted whole; oils use litres.'] } },
  { matches: (p) => p.startsWith('/owner/customers/'), help: { title: 'Customer statement help', intro: 'Review one customer’s balance history.', steps: ['Check delivery and payment rows in date order.', 'Use the balance to see what remains due.', 'Return to Customers to update contact details or custom prices.'] } },
  { matches: (p) => p.startsWith('/owner/customers'), help: { title: 'Customers help', intro: 'Manage shops and restaurants that receive deliveries.', steps: ['Add or edit customer details and opening balance.', 'Use Prices to set customer-specific selling prices; blank values use the product default.', 'Open Statement to review balances. Deactivate a customer to hide them from new deliveries while keeping history.'] } },
  { matches: (p) => p.startsWith('/owner/suppliers'), help: { title: 'Suppliers help', intro: 'Keep supplier details available when recording purchases.', steps: ['Add or edit a supplier’s name and contact details.', 'Only active suppliers can be selected for new purchases.', 'Deactivation preserves existing purchase history.'] } },
  { matches: (p) => p.startsWith('/owner/users'), help: { title: 'Users help', intro: 'Manage team logins and app access.', steps: ['Add a user with an email, password, role, and display name.', 'Owners can manage the business; delivery users can record and view their own deliveries.', 'Deactivate accounts to keep history while blocking access. Do not remove the last active owner.'] } },
  { matches: () => true, help: { title: 'More help', intro: 'Open less-used owner tools from here.', steps: ['Choose Customers, Suppliers, or Users to manage that area.', 'Export Weekly Backup downloads business-table data as CSV.', 'Keep backup files in a secure location.'] } },
]

export function ContextHelp() {
  const { pathname } = useLocation()
  const { language } = useLanguage()
  const [open, setOpen] = useState(false)
  const help = topics.find((topic) => topic.matches(pathname))?.help ?? topics[topics.length - 1].help

  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [open])

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={translate(`How this works: ${help.title}`, language)} title={translate('Help', language)} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-brand-900/20 bg-brand-50 text-brand-900 shadow-sm transition hover:bg-brand-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700">
        <CircleHelp className="h-5 w-5" aria-hidden="true" /><span className="sr-only">{translate('Help', language)}</span>
      </button>
      {open && createPortal(
        <div
          role="presentation"
          onClick={(event) => { if (event.target === event.currentTarget) setOpen(false) }}
          style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'rgb(0 0 0 / 60%)' }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="context-help-title" style={{ width: 'min(32rem, 100%)', maxHeight: 'min(85dvh, 48rem)', overflowY: 'auto', margin: 'auto', borderRadius: 16, padding: 20, background: 'var(--color-slate-900, #0f172a)', color: '#fff', boxShadow: '0 24px 80px rgb(0 0 0 / 40%)' }}>
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-white/15 pb-3">
              <h2 id="context-help-title" className="text-xl font-bold">{translate(help.title, language)}</h2>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white"><X className="h-5 w-5" aria-hidden="true" /></button>
            </div>
            <div className="space-y-4 text-base">
              <p>{translate(help.intro, language)}</p>
              <ol className="list-decimal space-y-3 pl-5">{help.steps.map((step) => <li key={step}>{translate(step, language)}</li>)}</ol>
              <button type="button" onClick={() => setOpen(false)} className="min-h-14 w-full rounded-xl bg-emerald-800 px-5 text-base font-bold text-white">{translate('Got it', language)}</button>
            </div>
          </section>
        </div>,
        document.body
      )}
    </>
  )
}
