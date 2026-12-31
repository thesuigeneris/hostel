name: "PRP-19: Enquiry follow-ups for owners"
status: done (see LEDGER.md, PRP-19 section)
confidence: 8/10. It extends the existing visit-request inbox (`services/visits.ts`); no new money and no new kind of personal data.

## Goal
Owners asked for a CRM and management platform "with every feature". Today a visit request is new, contacted or
closed, with call and WhatsApp links. An owner can't write down what was said, can't plan a call-back, and can't see
which enquiries turned into residents. This PRP adds that, so enquiries stop slipping.

## Rules
- **Notes:** the owner keeps one note per enquiry (up to 1,000 characters). The seeker doesn't see it in the app or on
  the website.
- **Follow-up date:** the owner can set or clear a call-back date, today up to 90 days ahead, on any open enquiry.
- **Due list:** an inbox filter "Due" shows open enquiries whose follow-up date is today or earlier, oldest first.
  The owner dashboard counts them.
- **Outcome on close:** closing can record the result: `joined`, `not_interested`, `no_reply` or `other`. A request
  the seeker withdrew is closed with no outcome. Closing clears the follow-up date.
- **Conversion:** the inbox shows, for the last 90 days, enquiries received and how many closed as `joined`.
- **Access:** only the hostel's owner (or an admin acting in the owner's workspace) reads or changes these; anyone
  else gets 404. Follow-ups and outcomes are part of the management app, so they need Pro or Partner; notes and
  statuses stay on every plan.
- **Privacy:** the note is data about the seeker, so it goes out in the seeker's data export with the rest of the
  request, as stored. Deleting the seeker's account deletes their requests, note included (as today).

## Not in this PRP
- Sending SMS or WhatsApp messages from the app (paid SMS; WhatsApp needs Meta business approval).
- Reminders outside the app (push or email).

## Success criteria
- [ ] Note, follow-up date, due list, outcome on close, conversion count → API tests
- [ ] Another owner, a seeker, and a Free plan (for follow-ups) are refused → API tests
- [ ] Website: owner writes a note, sets a follow-up, sees it under Due, closes it as joined → e2e
- [ ] App: the same from the owner's visits screen → app e2e

## Open questions
1. Should follow-ups be on the Free plan too? Default: Pro and Partner, as the spec puts the management app there.
   One gate in `services/visits.ts` changes it.
