import { createContext, useContext, useState, type ReactNode } from 'react'

export type Language = 'en' | 'si'
const STORAGE_KEY = 'srt-language'
const LanguageContext = createContext<{ language: Language; toggleLanguage: () => void } | null>(null)

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(() => {
    try { return localStorage.getItem(STORAGE_KEY) === 'si' ? 'si' : 'en' } catch { return 'en' }
  })
  function toggleLanguage() {
    setLanguage((current) => {
      const next = current === 'en' ? 'si' : 'en'
      try { localStorage.setItem(STORAGE_KEY, next) } catch { /* ignore storage errors */ }
      document.documentElement.lang = next === 'si' ? 'si' : 'en'
      return next
    })
  }
  return <LanguageContext.Provider value={{ language, toggleLanguage }}>{children}</LanguageContext.Provider>
}

export function useLanguage() {
  const context = useContext(LanguageContext)
  return context ?? { language: 'en' as const, toggleLanguage: () => {} }
}

export function LanguageToggleButton() {
  const { language, toggleLanguage } = useLanguage()
  return <button type="button" onClick={toggleLanguage} aria-label={language === 'en' ? 'සිංහලට මාරු වන්න' : 'Switch to English'} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-brand-900/20 bg-white px-3 text-base font-bold text-brand-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"><span aria-hidden="true">{language === 'en' ? 'සිං' : 'EN'}</span><span className="sr-only">{language === 'en' ? 'Switch to Sinhala' : 'Switch to English'}</span></button>
}

const si: Record<string, string> = {
  'Help': 'උදව්', 'English': 'English', 'සිංහල': 'සිංහල', 'Overview': 'සාරාංශය', 'Deliveries': 'බෙදාහැරීම්',
  'Collections': 'මුදල් එකතු කිරීම්', 'Collect': 'මුදල් එකතු කරන්න', 'Stock': 'තොගය', 'Customers': 'ගනුදෙනුකරුවන්',
  'Suppliers': 'සැපයුම්කරුවන්', 'Users': 'පරිශීලකයින්', 'More': 'තවත්', 'Home': 'මුල් පිටුව', 'Deliver': 'බෙදාහරින්න',
  'History': 'ඉතිහාසය', 'Add purchase': 'මිලදී ගැනීමක් එක් කරන්න', 'New delivery': 'නව බෙදාහැරීම', 'Morning Delivery': 'උදෑසන බෙදාහැරීම',
  'My deliveries': 'මගේ බෙදාහැරීම්', 'Stats': 'සංඛ්‍යාලේඛන', 'Search name, email, or role': 'නම, ඊමේල් හෝ භූමිකාව සොයන්න',
  'Refresh': 'නැවුම් කරන්න', 'Add user': 'පරිශීලකයෙකු එක් කරන්න', 'Try again': 'නැවත උත්සාහ කරන්න',
  'How this works: Stats help': 'මෙය ක්‍රියා කරන ආකාරය: සංඛ්‍යාලේඛන', 'How this works: Deliveries help': 'මෙය ක්‍රියා කරන ආකාරය: බෙදාහැරීම්',
  'How this works: Delivery history help': 'මෙය ක්‍රියා කරන ආකාරය: බෙදාහැරීම් ඉතිහාසය', 'How this works: Delivery help': 'මෙය ක්‍රියා කරන ආකාරය: බෙදාහැරීම',
  'How this works: Collections help': 'මෙය ක්‍රියා කරන ආකාරය: මුදල් එකතු කිරීම්', 'How this works: Stock help': 'මෙය ක්‍රියා කරන ආකාරය: තොගය',
  'How this works: Customer statement help': 'මෙය ක්‍රියා කරන ආකාරය: ගනුදෙනුකරු ප්‍රකාශය', 'How this works: Customers help': 'මෙය ක්‍රියා කරන ආකාරය: ගනුදෙනුකරුවන්',
  'How this works: Suppliers help': 'මෙය ක්‍රියා කරන ආකාරය: සැපයුම්කරුවන්', 'How this works: Users help': 'මෙය ක්‍රියා කරන ආකාරය: පරිශීලකයින්',
  'How this works: More help': 'මෙය ක්‍රියා කරන ආකාරය: තවත්', 'Stats help': 'සංඛ්‍යාලේඛන උදව්', 'Deliveries help': 'බෙදාහැරීම් උදව්',
  'Delivery history help': 'බෙදාහැරීම් ඉතිහාසය උදව්', 'Delivery help': 'බෙදාහැරීමේ උදව්', 'Collections help': 'මුදල් එකතු කිරීමේ උදව්',
  'Stock help': 'තොග උදව්', 'Customer statement help': 'ගනුදෙනුකරු ප්‍රකාශ උදව්', 'Customers help': 'ගනුදෙනුකරුවන් පිළිබඳ උදව්',
  'Suppliers help': 'සැපයුම්කරුවන් පිළිබඳ උදව්', 'Users help': 'පරිශීලකයින් පිළිබඳ උදව්', 'More help': 'තවත් උදව්', 'Got it': 'හරි',
  'Live quantities, average cost, purchases, and adjustments': 'වත්මන් ප්‍රමාණ, සාමාන්‍ය පිරිවැය, මිලදී ගැනීම් සහ සංශෝධන',
  'Recent movements': 'මෑත තොග චලනයන්', 'No movements yet.': 'තවම තොග චලනයන් නැත.',
  'Eggs': 'බිත්තර', 'Palm Oil': 'පාම් තෙල්', 'Coconut Oil': 'පොල් තෙල්', 'Low': 'අඩුයි',
  'Sale price:': 'විකුණුම් මිල:', 'Avg cost:': 'සාමාන්‍ය පිරිවැය:', 'Low alert at:': 'අඩු තොග සීමාව:',
  'Adjust': 'සංශෝධනය', 'Opening stock': 'ආරම්භක තොගය', 'Opening set': 'ආරම්භක තොගය සකසා ඇත', 'Price': 'මිල',
  'Recent purchases': 'මෑත මිලදී ගැනීම්', 'Movement history': 'තොග චලන ඉතිහාසය',
  'Workspace administration': 'කාර්ය කණ්ඩායම් පරිපාලනය',
  'Refresh users': 'පරිශීලකයින් නැවුම් කරන්න',
  'Total users': 'මුළු පරිශීලකයින්', 'Active': 'සක්‍රිය', 'Owners': 'හිමිකරුවන්', 'Delivery': 'බෙදාහැරීම',
  'Showing inactive users': 'අක්‍රිය පරිශීලකයින් පෙන්වයි', 'Show inactive': 'අක්‍රිය අය පෙන්වන්න', 'Hide inactive': 'අක්‍රිය අය සඟවන්න',
  'Loading stock...': 'තොගය පූරණය වෙමින්...', 'No stock movements yet.': 'තවම තොග චලනයන් නැත.',
  'Recent purchases (': 'මෑත මිලදී ගැනීම් (', 'Movement history (': 'තොග චලන ඉතිහාසය (',
  'No purchases yet': 'තවම මිලදී ගැනීම් නැත', 'No products found': 'භාණ්ඩ හමු නොවීය',
  'Your session has expired. Please sign in again.': 'ඔබගේ සැසිය කල් ඉකුත් වී ඇත. නැවත පුරනය වන්න.',
  'Something went wrong': 'දෝෂයක් සිදු විය', 'Loading users...': 'පරිශීලකයින් පූරණය වෙමින්...',
  'Switch to Sinhala': 'සිංහලට මාරු වන්න', 'Switch to English': 'ඉංග්‍රීසි වෙත මාරු වන්න',
  'Review sales, costs, stock value, collections, and overdue balances for a date range.': 'තෝරාගත් කාල සීමාවක විකුණුම්, පිරිවැය, තොග වටිනාකම, එකතු කළ මුදල් සහ හිඟ ශේෂ බලන්න.',
  'Choose Today, Week, Month, or Custom.': 'අද, සතිය, මාසය හෝ අභිරුචි කාල සීමාව තෝරන්න.',
  'Read the summary cards and product/customer breakdowns.': 'සාරාංශ කාඩ්පත් සහ භාණ්ඩ/ගනුදෙනුකරු විස්තර බලන්න.',
  'Use Download CSV to save the displayed date range. Voided records are excluded.': 'පෙන්වන කාල සීමාව CSV ලෙස සුරකින්න. අවලංගු කළ වාර්තා ඇතුළත් නොවේ.',
  'Record and review customer deliveries.': 'ගනුදෙනුකරුවන්ගේ බෙදාහැරීම් සටහන් කර පරීක්ෂා කරන්න.',
  'Use New delivery, choose the customer, enter quantities, and review the balance before saving.': 'නව බෙදාහැරීම තෝරා ගනුදෙනුකරු සහ ප්‍රමාණ ඇතුළත් කර ශේෂය පරීක්ෂා කර සුරකින්න.',
  'Eggs use 30 per tray plus loose eggs; oils use litres.': 'බිත්තර තැටියකට 30ක් සහ ඉතිරි බිත්තර ලෙස දක්වන්න; තෙල් ලීටර්වලින් දක්වන්න.',
  'Open a delivery card to download/share its note. Owners can void completed deliveries with a reason.': 'බෙදාහැරීමේ සටහන බාගැනීමට හෝ බෙදාගැනීමට එහි කාඩ්පත විවෘත කරන්න. හිමිකරුවන්ට හේතුවක් සමඟ සම්පූර්ණ බෙදාහැරීම් අවලංගු කළ හැක.',
  'Find deliveries recorded by your account.': 'ඔබගේ ගිණුමෙන් සටහන් කළ බෙදාහැරීම් සොයන්න.',
  'Search or filter the list.': 'ලැයිස්තුව සොයන්න හෝ පෙරන්න.',
  'Open a delivery card to download or share its note.': 'සටහන බාගැනීමට හෝ බෙදාගැනීමට බෙදාහැරීමේ කාඩ්පත විවෘත කරන්න.',
  'If a delivery is missing, refresh after checking your connection.': 'බෙදාහැරීමක් නොපෙනේ නම් සම්බන්ධතාව පරීක්ෂා කර නැවුම් කරන්න.',
  'Create a delivery and review your own delivery history.': 'බෙදාහැරීමක් සාදා ඔබගේ ඉතිහාසය පරීක්ෂා කරන්න.',
  'Tap New delivery and select a shop.': 'නව බෙදාහැරීම තට්ටු කර වෙළඳසැලක් තෝරන්න.',
  'Enter eggs as trays and loose eggs, or oil in litres.': 'බිත්තර තැටි සහ ඉතිරි බිත්තර ලෙසත් තෙල් ලීටර් ලෙසත් ඇතුළත් කරන්න.',
  'Review the amount and balance, then save. Wait for the success screen before starting another delivery.': 'මුදල සහ ශේෂය පරීක්ෂා කර සුරකින්න. තවත් එකක් ආරම්භ කිරීමට පෙර සාර්ථක බව පෙන්වන තුරු රැඳී සිටින්න.',
  'Record customer payments and review payment history.': 'ගනුදෙනුකරුගේ ගෙවීම් සටහන් කර ඉතිහාසය පරීක්ෂා කරන්න.',
  'Choose a shop with an outstanding balance.': 'හිඟ ශේෂයක් ඇති වෙළඳසැලක් තෝරන්න.',
  'Enter an amount no greater than the amount due and select the payment method.': 'ගෙවිය යුතු මුදලට වඩා වැඩි නොවන මුදලක් ඇතුළත් කර ගෙවීමේ ක්‍රමය තෝරන්න.',
  'Review and save. Use the history tab to download or share a receipt.': 'පරීක්ෂා කර සුරකින්න. රිසිට්පත බාගැනීමට හෝ බෙදාගැනීමට ඉතිහාසය භාවිතා කරන්න.',
  'Manage product quantities, costs, prices, and stock history.': 'භාණ්ඩ ප්‍රමාණ, පිරිවැය, මිල සහ තොග ඉතිහාසය කළමනාකරණය කරන්න.',
  'Use Opening stock once for inventory already on hand.': 'දැනට ඇති තොගය සඳහා ආරම්භක තොගය එක් වරක් භාවිතා කරන්න.',
  'Use Add purchase for new stock and enter quantity plus unit cost.': 'නව තොග සඳහා මිලදී ගැනීමක් එක් කර ප්‍රමාණය සහ ඒකක පිරිවැය ඇතුළත් කරන්න.',
  'Use Adjust for counted differences, breakage, or spoilage. Eggs are counted whole; oils use litres.': 'ගණන් වෙනසක්, කැඩීමක් හෝ නරක්වීමක් සඳහා සංශෝධනය භාවිතා කරන්න. බිත්තර සම්පූර්ණ ගණනින්ද තෙල් ලීටර්වලින්ද දක්වන්න.',
  'Review one customer’s balance history.': 'එක් ගනුදෙනුකරුවෙකුගේ ශේෂ ඉතිහාසය පරීක්ෂා කරන්න.',
  'Check delivery and payment rows in date order.': 'දින අනුපිළිවෙළින් බෙදාහැරීම් සහ ගෙවීම් බලන්න.',
  'Use the balance to see what remains due.': 'තවදුරටත් ගෙවිය යුතු මුදල ශේෂයෙන් බලන්න.',
  'Return to Customers to update contact details or custom prices.': 'සම්බන්ධතා තොරතුරු හෝ විශේෂ මිල යාවත්කාලීන කිරීමට ගනුදෙනුකරුවන් වෙත යන්න.',
  'Keep supplier details available when recording purchases.': 'මිලදී ගැනීම් සටහන් කිරීමේදී සැපයුම්කරුගේ තොරතුරු භාවිතා කරන්න.',
  'Add or edit a supplier’s name and contact details.': 'සැපයුම්කරුගේ නම සහ සම්බන්ධතා තොරතුරු එක් කරන්න හෝ වෙනස් කරන්න.',
  'Only active suppliers can be selected for new purchases.': 'නව මිලදී ගැනීම් සඳහා සක්‍රිය සැපයුම්කරුවන් පමණක් තෝරාගත හැක.',
  'Deactivation preserves existing purchase history.': 'අක්‍රිය කිරීමෙන් පැරණි මිලදී ගැනීම් ඉතිහාසය මැකෙන්නේ නැත.',
  'Manage team logins and app access.': 'කණ්ඩායමේ පිවිසුම් සහ යෙදුම් ප්‍රවේශය කළමනාකරණය කරන්න.',
  'Add a user with an email, password, role, and display name.': 'ඊමේල්, මුරපදය, භූමිකාව සහ පෙන්වන නම සමඟ පරිශීලකයෙකු එක් කරන්න.',
  'Owners can manage the business; delivery users can record and view their own deliveries.': 'හිමිකරුවන්ට ව්‍යාපාරය කළමනාකරණය කළ හැක. බෙදාහැරීමේ පරිශීලකයින්ට තම බෙදාහැරීම් සටහන් කර බැලිය හැක.',
  'Deactivate accounts to keep history while blocking access. Do not remove the last active owner.': 'ඉතිහාසය තබාගෙන ප්‍රවේශය නවත්වීමට ගිණුම් අක්‍රිය කරන්න. අවසන් සක්‍රිය හිමිකරු ඉවත් නොකරන්න.',
  'Open less-used owner tools from here.': 'අඩුවෙන් භාවිතා කරන හිමිකරු මෙවලම් මෙතැනින් විවෘත කරන්න.',
  'Choose Customers, Suppliers, or Users to manage that area.': 'අදාළ කොටස කළමනාකරණය කිරීමට ගනුදෙනුකරුවන්, සැපයුම්කරුවන් හෝ පරිශීලකයින් තෝරන්න.',
  'Export Weekly Backup downloads business-table data as CSV.': 'සතිපතා උපස්ථය අපනයනය කිරීමෙන් ව්‍යාපාර දත්ත CSV ලෙස බාගත වේ.',
  'Keep backup files in a secure location.': 'උපස්ථ ගොනු ආරක්ෂිත ස්ථානයක තබන්න.',
}

Object.assign(si, {
  'Sales, cost, gross profit, and balances (Asia/Colombo)': 'විකුණුම්, පිරිවැය, දළ ලාභය සහ ශේෂ (ආසියා/කොළඹ)',
  'Download CSV': 'CSV බාගන්න', 'Today': 'අද', 'Week': 'සතිය', 'Month': 'මාසය', 'Custom': 'අභිරුචි',
  'Sales': 'විකුණුම්', 'Cost of goods': 'භාණ්ඩ පිරිවැය', 'Gross profit': 'දළ ලාභය', 'Gross margin': 'දළ ලාභ ප්‍රතිශතය',
  'Money collected': 'එකතු කළ මුදල්', 'Total outstanding': 'මුළු හිඟය', 'Stock value': 'තොග වටිනාකම', 'Breakage / spoilage': 'කැඩුණු / නරක් වූ',
  'Daily Sales & Profit': 'දෛනික විකුණුම් සහ ලාභය', 'Profit by product': 'භාණ්ඩ අනුව ලාභය', 'Profit by customer': 'ගනුදෙනුකරු අනුව ලාභය',
  'Low stock': 'අඩු තොගය', 'Overdue shops': 'හිඟ ගෙවීම් ඇති වෙළඳසැල්', 'No stats available': 'සංඛ්‍යාලේඛන නොමැත',
  'Calculating stats...': 'සංඛ්‍යාලේඛන ගණනය වෙමින්...', 'No sales in this period.': 'මෙම කාලයේ විකුණුම් නැත.',
  'All deliveries across staff': 'කාර්ය මණ්ඩලයේ සියලු බෙදාහැරීම්', 'Deliveries you recorded': 'ඔබ සටහන් කළ බෙදාහැරීම්',
  'Search number, shop, or driver': 'අංකය, වෙළඳසැල හෝ රියදුරු සොයන්න', 'Search deliveries': 'බෙදාහැරීම් සොයන්න',
  'Filter status': 'තත්ත්වය පෙරන්න', 'All': 'සියල්ල', 'Completed': 'සම්පූර්ණයි', 'Voided': 'අවලංගුයි',
  'From date': 'ආරම්භක දිනය', 'To date': 'අවසන් දිනය', 'Loading deliveries...': 'බෙදාහැරීම් පූරණය වෙමින්...',
  'No deliveries yet': 'තවම බෙදාහැරීම් නැත', 'PDF': 'PDF', 'Share': 'බෙදාගන්න',
  'Search shop, receipt number, or cheque': 'වෙළඳසැල, රිසිට් අංකය හෝ චෙක්පත සොයන්න', 'Search collections': 'මුදල් එකතු කිරීම් සොයන්න',
  'Due shops': 'හිඟ ගෙවීම් ඇති වෙළඳසැල්', 'Payments': 'ගෙවීම්', 'Loading collections...': 'මුදල් එකතු කිරීම් පූරණය වෙමින්...',
  'No money due': 'හිඟ මුදල් නැත', 'All shop balances are settled.': 'සියලු වෙළඳසැල් ශේෂ ගෙවා ඇත.', 'No payments yet': 'තවම ගෙවීම් නැත',
  'Shops and restaurants': 'වෙළඳසැල් සහ ආපනශාලා', 'Add customer': 'ගනුදෙනුකරුවෙකු එක් කරන්න',
  'Search name, phone, address': 'නම, දුරකථනය හෝ ලිපිනය සොයන්න', 'Search customers': 'ගනුදෙනුකරුවන් සොයන්න',
  'Loading customers...': 'ගනුදෙනුකරුවන් පූරණය වෙමින්...', 'No customers found': 'ගනුදෙනුකරුවන් හමු නොවීය',
  'Add supplier': 'සැපයුම්කරුවෙකු එක් කරන්න', 'Loading suppliers...': 'සැපයුම්කරුවන් පූරණය වෙමින්...', 'No suppliers found': 'සැපයුම්කරුවන් හමු නොවීය',
  'Email address': 'ඊමේල් ලිපිනය', 'Password': 'මුරපදය', 'Sign in': 'පුරනය වන්න', 'Signing in…': 'පුරනය වෙමින්…',
  'Enter your password': 'ඔබගේ මුරපදය ඇතුළත් කරන්න', 'Log out': 'ඉවත්වන්න', 'Business workspace': 'ව්‍යාපාරික වැඩපිළිවෙළ',
  'Name': 'නම', 'Phone': 'දුරකථනය', 'Address': 'ලිපිනය', 'Save customer': 'ගනුදෙනුකරු සුරකින්න', 'Save supplier': 'සැපයුම්කරු සුරකින්න',
  'Save': 'සුරකින්න', 'Edit': 'සංස්කරණය', 'Statement': 'ගිණුම් ප්‍රකාශය', 'Prices': 'මිල ගණන්', 'Deactivate': 'අක්‍රිය කරන්න', 'Activate': 'සක්‍රිය කරන්න',
  'Loading statement...': 'ගිණුම් ප්‍රකාශය පූරණය වෙමින්...', 'Customer not found': 'ගනුදෙනුකරු හමු නොවීය',
  'Suppliers, customers, users, and weekly backup': 'සැපයුම්කරුවන්, ගනුදෙනුකරුවන්, පරිශීලකයින් සහ සතිපතා උපස්ථය',
  'Export Weekly Backup (CSV)': 'සතිපතා උපස්ථය අපනයනය (CSV)', 'Exporting backup...': 'උපස්ථය අපනයනය වෙමින්...',
  'Choose shop': 'වෙළඳසැල තෝරන්න', 'Add items': 'භාණ්ඩ එක් කරන්න', 'Review delivery': 'බෙදාහැරීම පරීක්ෂා කරන්න',
  'Search shop or restaurant': 'වෙළඳසැලක් හෝ ආපනශාලාවක් සොයන්න', 'No active shops found.': 'සක්‍රිය වෙළඳසැල් හමු නොවීය.',
  'Loading shops...': 'වෙළඳසැල් පූරණය වෙමින්...', 'Loading prices and stock...': 'මිල සහ තොග පූරණය වෙමින්...',
  'Total': 'එකතුව', 'Back': 'ආපසු', 'Close': 'වසන්න', 'Cancel': 'අවලංගු කරන්න',
})

export function translate(text: string, language: Language): string {
  return language === 'si' ? (si[text] ?? text) : text
}
