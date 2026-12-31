name: "PRP-20: Deposits for owner-added residents"
status: done (see LEDGER.md, PRP-20 section)
confidence: 8/10. Records only, like the rent tracker; money never moves through Hostels.

## Goal
Owners asked for "every feature" a hostel needs. The rent tracker records monthly rent, but the security deposit an
owner takes at move-in, and what they return at move-out, live in notebooks. Deposit disputes are among the most common
complaints about PGs, so recording them where the resident sees the same record builds the trust the platform is about.

## Rules
- **Who:** residents the owner added to the register (residency source `owner`), on Pro or Partner. Partner-hostel
  subscribers pay no advance, so they have no deposit here.
- **Recording:** one deposit per stay: amount in whole rupees (at least ₹1), the date received, and how (cash, UPI, bank,
  other), with an optional note. The owner can correct it until it is refunded.
- **Refund:** at or after move-out the owner records the refund: deductions (each with a reason and an amount), the
  date and the method. The refund is the deposit less the deductions, never below zero. Once recorded it is final.
- **Resident sees it:** the resident sees their own deposit and refund, with every deduction and its reason, on their
  stay page and in the app. They can't change it.
- **Owner summary:** the register shows each resident's deposit, and the total held now (received, not yet refunded).
- **Access:** only the hostel's owner (or an admin in the owner's workspace) records deposits; others get 404. Free
  plans get 402.
- **Privacy:** the resident's export includes their deposit. Deleting their account keeps the record on the hostel's
  side without their name (as the register already does), because it is a financial record.

## Not in this PRP
- Collecting or holding deposits through Hostels (needs an escrow partner and legal advice).
- Interest on deposits, and state tenancy rules.

## Success criteria
- [ ] Record, correct, refund with deductions; refund never below zero; refunded is final → API tests
- [ ] Only owner-added stays on Pro or Partner; other owners 404; the resident sees but can't change it → API tests
- [ ] Website: owner records a deposit and a refund; the resident sees both → e2e
- [ ] App: the owner records a deposit; the resident sees it → app e2e

## Open questions
1. Should Free owners record deposits too? Default: Pro and Partner, as for the rent tracker.
