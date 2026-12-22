name: "PRP-15: Household ledger: shared rent and expenses, who owes whom"
status: done (see LEDGER.md; app verified on the web build)
confidence: 7/10. The arithmetic is small and fully testable. The risk is scope: it is a new product area, so v1 stays a record of who owes whom and never moves money.

## Goal
People who share a flat or a room, and families, keep one record of what each person paid and owes: rent, groceries,
food orders, bills. Asked for by the owner on 2026-11-19 and 2026-11-20 ("splitting bills, noting what each of them
bought … calculates who paid … if they wanna pay rent only or to roommate only … like cred here but for whole house
management … for families to track everything they are spending").

## The rule that keeps this safe: a ledger, not a wallet
Hostels **never holds or moves this money**. It records who paid and who owes. Paying a person happens in their own UPI
app, from a `upi://pay` link to the UPI ID that person chose to share. No float, no wallet, no payment-aggregator role.

## What (behaviour)
- **Households** of three kinds: `flat`, `room`, `family`. Whoever creates one is its first member.
- **Members** are invited by phone and must accept. An invite links only to an account whose phone is verified (the M3
  rule for hostel invites). Any member can invite. A member can leave only when they owe and are owed nothing.
- **Expenses**: who paid, amount (whole rupees), what for, category (`rent`, `groceries`, `food`, `utilities`,
  `household`, `other`), date, and who shares it: equally among the people who used it, or exact amounts. Shares are
  stored and always add up to the amount; an equal split's leftover rupees go to the first members, one each.
- **Two balances**: rent, and everything else. So a person can settle rent only, the rest only, or both.
- **Settling up**: the app suggests payments that clear a balance, largest debt to largest credit: never more than one
  fewer than the people involved (the true minimum is a hard problem; this bound is what is promised). Recording
  a payment ("Ravi paid Asha ₹2,000, rent") is a record; the UPI link is a convenience.
- **Spending summary**: per month, totals by category and by person, for families tracking where money goes.
- **Corrections**: whoever added an expense can delete it; it stays visible as removed, and balances drop it. An
  expense that names someone who has left stays as recorded (409), since they left at a zero balance.
- **Privacy**: only members see a household. My data export includes my households. Deleting my account keeps the
  household's history for the others, with my name removed ("Former member").

## Not in this PRP
- Ordering from Zomato, Swiggy, Zepto or Blinkit, or comparing their prices: none offer ordering APIs, and scraping
  breaks their terms. An expense can be logged as a food order.
- Coupons and brand tie-ups (need real partnerships), rental agreements (need a lawyer's template and stamp duty
  rules), roommate finding (PRP-16), flat listings (PRP-17).
- Reminders by SMS or push (paid, or out of scope in v1).

## Success criteria
- [ ] Create a household; invite by phone; the invitee accepts or declines; an unverified phone never links → API test
- [ ] An equal split of ₹1,000 among 3 stores 334/333/333; exact shares must add up or are refused → API + shared unit test
- [ ] Balances per member, in two buckets, add up to zero; suggested payments clear them in at most members − 1 steps → shared unit test (property-style over random cases)
- [ ] Recording a payment moves only its bucket; leaving with a balance is refused → API test
- [ ] Non-members get 404 on everything → API test
- [ ] Export includes my households; deleting my account keeps others' balances and removes my name → API test
- [ ] Website and app: create, invite, add an expense, see who owes whom, record a payment → e2e (web and app)

## Open questions
1. Should a UPI ID be required, or optional per member? Default: optional; the pay link shows only when one is set.
2. Who may delete an expense: only who added it (default), or any member?
3. Should a household admin exist (remove members, rename)? Default: no roles in v1; any member can invite and rename.
4. May an expense naming someone who has left be removed? Default: no, so a balance settled at leaving stays
   settled; a correction is a new expense or payment among the members still here.
