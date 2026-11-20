name: "PRP-14: Payment receipts for residents"
status: in progress (see LEDGER.md)
confidence: 8/10. Everything a receipt shows is already on the paid bill. The risk is wording: it must not claim to be a tax invoice, or pass a test payment off as real money.

## Goal
A resident can open, print or save a receipt for every bill they paid, on the website and in the app.
Listed in `docs/product/future-enhancements.md` ("Rent receipts … for income tax HRA claims"); asked for by the owner on 2026-11-20 ("everything receipts n all will be available digitally").

## Rules
- **One receipt per paid bill**, from the bill itself: period, rent, food, meal credit (as a minus line), total, date paid, payment reference.
- **Only the payer sees it.** Someone else's bill, an unpaid bill, or a made-up id answers 404.
- **Not a tax invoice.** The page says so. It names the hostel the bill was for and that it was paid through Hostels; it makes no claim about who legally received the money (the CA's principal-or-agent question is open).
- **Real money only counts as real.** A simulated or Razorpay test payment shows a clear "not a real payment" notice, as payouts and revenue already treat it.
- **Website:** `/account/receipts/[id]`, with a print button (the browser saves it as PDF). **App:** a receipt screen. Both linked from each paid bill.
- **No false promise:** the profile's email hint said "For bill receipts", but no email is ever sent. It now just says the email is optional.

## Not in this PRP
- **Owner plan bills.** Owners will want GST tax invoices for their business; that needs GST registration and the CA's answer.
- **Emailing receipts.** Needs an email provider (not free at scale; needs approval).
- **The owner's PAN on the receipt.** HRA claims above ₹1,00,000 of rent a year need the landlord's PAN. That is a new personal-data field on owners: an open question.

## Success criteria
- [ ] The payer gets the receipt; lines add up to the total; another person, an unpaid bill and an unknown id get 404 → `receipts.test.ts`
- [ ] A live payment is `real: true`; a simulated one is `real: false` → `receipts.test.ts`
- [ ] Website: a resident opens a receipt from their account and sees its lines and the "not a tax invoice" note; no serious accessibility findings → e2e `receipts.spec.ts`
- [ ] App: a resident opens a receipt from My Stay → `apps/mobile/e2e/resident.spec.ts`

## Open questions
1. Should receipts carry the owner's PAN (owners would enter it) for HRA claims above ₹1,00,000 a year?
2. Who is named as the recipient on a tax invoice: Hostels or the hostel? (The CA question; affects owner plan bills too.)
