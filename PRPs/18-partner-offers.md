name: "PRP-18: Partner offers and coupons (the system, without partners yet)"
status: planned (see LEDGER.md)
confidence: 8/10. Plain catalogue and claim records; no money moves. The risk is honesty: no brand appears until a real deal is signed.

## Goal
A CRED- or GPay-style offers section: brand coupons residents and owners can open, copy and use. Asked for by the owner
on 2026-11-20: "coupons of different brands and all not now.. we'll get them once we partner with all of those.. until
then well have to build all necessary.. once we get we can fill the info."

So this PRP builds everything **except the partners**: an admin fills in each brand and offer once its deal is signed.

## Rules
- **No invented partners.** Nothing is seeded with a real brand's name. Until an admin adds one, people see
  "No offers yet". Browser tests create their own test brand through the admin console.
- **Brands** (admin only): name, logo (an uploaded photo), website or app link, short description, active.
- **Offers** (admin only): brand, title, details, terms, a coupon code or a link (at least one), start and end dates
  (IST calendar dates), who sees it (everyone signed in, residents with a running plan, or hostel owners), optionally
  a total limit, active. One claim per person per offer (a unique index holds it, even on a double tap).
- **People** see offers that are active, inside their dates, meant for them, and not used up. "Get code" records a claim
  and shows the code; claiming again shows the same code instead of a new claim.
- **Total limits** are enforced with one conditional counter update, so two people can't both take the last coupon.
- **No money and no points.** Hostels doesn't pay cashback or hold reward balances (a stored balance is a wallet). Any
  money in a deal is settled between Hostels and the brand outside the app.
- **Reporting:** the admin console shows claims per offer, for the brand's monthly report.
- **Staff** don't manage offers (they are commercial terms): admin only, deny by default (PRP-13).

## Not in this PRP
- Cashback, reward points, scratch cards with money value (stored value; needs a PPI licence or an accounting decision).
- Automatic coupon codes from a brand's system (needs each brand's API, once signed).
- Who funds a coupon (already an open question in `docs/product/future-enhancements.md`).

## Success criteria
- [ ] Admin adds a brand and an offer; staff and residents can't → API test
- [ ] People see only active, in-date, meant-for-them, not-used-up offers → API test
- [ ] Claim shows the code; claiming again returns the same code; the total limit holds under two claims at once → API test
- [ ] With no brands, people see "No offers yet" → web e2e
- [ ] Website and app: an admin-added offer appears; "Get code" shows the code → web and app e2e

## Open questions
1. Which audiences matter first: residents only, or owners too (for kitchen and hostel supplies)?
2. Should owners see residents' claims of offers tied to their hostel? Default: no.
