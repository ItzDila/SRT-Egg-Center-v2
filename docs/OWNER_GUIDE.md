# SRT Egg Center — Owner Guide (1 Page)

## 1. Daily Routine
- **Stock:** Open **Stock** to check Eggs, Coconut oil, and Palm oil. Tap **Add purchase** when stock arrives from a supplier. Tap **Adjust** for broken/spoiled stock (use a minus number and a reason).
- **Deliveries:** Open **Deliver** → **New delivery** → pick shop → enter quantities → Review → Confirm → **Download PDF** or **Share** on WhatsApp. Your drivers can do the same from their own login.
- **Collections:** Open **Collect** to see shops with money due (largest balance first). Tap a shop → **Full amount** or part amount → Cash / Bank / Cheque → Confirm → **Download PDF** or **Share**. Use **Payments** to find old receipts and void a wrong payment.
- **Stats:** Open **Stats** for Today / Week (last 7 days) / Month (from the 1st) / Custom dates. Voided deliveries and payments are left out. Tap **Download CSV** to save the period you are viewing (summary, profit by product and customer, daily trend, low stock, and overdue shops).

## 2. Users (Staff Logins)
Open **More → Users** (or **Users** in the laptop sidebar).
- **Add user:** Enter full name, email, password (8+ characters), and role → **Add user**. Give the email and password to the person.
- **Roles:** *Owner* sees everything. *Delivery* can only record deliveries and see/re-download their own delivery notes. They never see costs, profit, suppliers, purchases, or payments.
- **Edit:** Change a name or role. You cannot change your own role — ask another owner.
- **Reset password:** Set a new password and give it to the user. Their old password stops working.
- **Deactivate (recommended):** The person is blocked from reading or saving anything right away, and their history stays. An app they already have open signs out at its next check (within a minute, when they switch back to it, or when they reopen it). They see `Account disabled. Contact the owner.` if they try to sign in.
- **Delete (permanent):** Only works when the user has **no** deliveries, payments, purchases, or stock records. If they have history, the app refuses — deactivate them instead.
- **Safety:** You cannot deactivate or delete yourself, and there is always **at least one active owner**. The database also enforces this.

## 3. Overdue Shops (Stats)
A shop appears under **Overdue shops** when its balance is more than Rs 0 **and** its oldest unpaid bill is more than **7 days** old (Sri Lanka days).
- Payments count against the **oldest bill first**.
- An **opening balance** is treated as a bill from the day the customer was added.
- Up to 10 shops are shown, most overdue first. Shops that are only a few days late are not listed here — see **Collect** for every unpaid shop.

## 4. Fixing Mistakes (Never Delete)
- **Wrong delivery:** **Deliver** → find it → **Void** → enter reason. Stock returns at the cost saved on the delivery and balances update. *If it was already paid, void the payment first.*
- **Wrong payment / returned cheque:** **Collect → Payments** → **Void** → enter reason. The balance is restored.
- **Wrong purchase:** **Stock → Recent purchases** → **Void** → enter reason. Stock and average cost are recalculated.
- Voided records stay visible with **who** voided them and **when**, and they are excluded from Stats sales and collections.

## 5. Backups and Reports
- **Stats → Download CSV** saves the period currently on screen as `SRT_Stats_<start>_to_<end>.csv` (summary, profit by product and customer, daily trend, low stock, overdue shops). The button stays disabled until valid stats for the selected dates have loaded.
- **More → Export Weekly Backup (CSV)** downloads all business tables into one file. Keep it somewhere safe (Google Drive / email to yourself).
- **Do not delete business records.** For removing test data, read `supabase/cleanup_test_data.sql` and confirm each step before running anything.
