name: "PRP-21: Expenses and monthly profit for owners"
status: done (see LEDGER.md, PRP-21 section)
confidence: 8/10. Records only, built on the rent tracker (Pro) and payouts (Partner) that already exist.

## Goal
Owners asked for "every feature" to run a hostel. They can see rent coming in, but not what the hostel costs, so they
can't see whether it makes money. This PRP adds expenses and a monthly profit view made only of numbers the owner
entered or Hostels recorded, each line named, so nothing is guessed.

## Rules
- **Expenses:** the owner records an expense per hostel: date, category (electricity, water, staff, food and
  groceries, repairs, building rent, internet, cleaning, other), amount in whole rupees, optional note. They can delete
  a wrong one. No edits: delete and add again, so the list stays an honest log.
- **Monthly profit:** for a month, income is the rent recorded in the rent tracker for that month plus the Hostels
  payout for that month (net of the platform fee; partner hostels). Costs are the expenses dated in that month plus the
  Hostels plan bills paid with real money for periods starting that month (test and simulated payments never count,
  as for the platform's own revenue). Profit is income less costs. Every line is shown, with where
  it came from.
- **Access:** Pro or Partner; only the hostel's owner (or an admin in the owner's workspace); others get 404.
- **Not advice:** the page says it is a record of what was entered, not accounts or tax advice.

## Not in this PRP
- GST, TDS, invoices, or anything filed with the government (needs a CA).
- Bank feeds or receipt scanning.

## Success criteria
- [ ] Record and delete expenses; categories and amounts checked; listed newest first for a month → API tests
- [ ] Monthly profit adds rent recorded, payouts, expenses and paid plan bills correctly → API tests
- [ ] Free 402, other owners 404 → API tests
- [ ] Website: owner records expenses and sees the month's profit → e2e
- [ ] App: owner records an expense and sees the profit → app e2e

## Open questions
1. Should Free owners track expenses? Default: Pro and Partner, as for the rent tracker.
