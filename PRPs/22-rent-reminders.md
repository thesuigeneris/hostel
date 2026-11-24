name: "PRP-22: Rent reminders inside the app for residents an owner added"
status: done (see LEDGER.md, PRP-22 section)
confidence: 8/10. Built on the rent tracker, owner-added stays and the in-app signals of
`docs/superpowers/specs/2026-11-13-resident-signals.md`. No push, SMS or e-mail.

## Goal
Owners on Pro and Partner track rent they collect themselves. Today the only reminder is a WhatsApp link that opens on
the owner's phone; nothing reaches the resident inside Hostels and the owner cannot tell whether a reminder was seen.
This PRP adds a reminder the owner sends from the rent tracker, which the resident sees on their stay with the amounts
the owner recorded, and which the owner sees acknowledged.

## Rules
- **Who can be reminded:** a stay the owner added (source `owner`) that the resident accepted (`active`, or `ended` for
  months inside the stay). An invite not yet accepted has no one to read it; the WhatsApp link stays for those.
- **Which month:** the current IST month or an earlier one, inside the stay (start month to end date). Not a future
  month.
- **Only when money is due:** the month's amount due (the rent record, else the stay's monthly rent) is above the
  amount recorded as paid. A month paid in full cannot be reminded.
- **How often:** at most one reminder per stay per month per IST day, enforced by a unique index; a second one that day
  is refused. "Remind all unpaid" sends to every eligible resident not yet reminded that day and reports how many it
  reached.
- **Message:** optional, up to 200 characters, written by the owner. Without one the resident sees the amounts only.
- **What the resident sees:** on their stay, one card per reminded month still not paid in full, newest first: the
  amount still due, the amount due and the amount recorded as paid, the date of the latest reminder and its message.
  Recording the month as paid removes the card when it is next read; nothing is stored about the due state.
- **Seen:** the resident taps "Got it", which marks every reminder on that stay as seen. The owner's rent sheet shows
  when the latest reminder was sent, how many were sent for the month, and when it was seen.
- **Signals:** `GET /me/signals` gains `rentReminders`, the number of reminded months, across the person's stays, that
  are unpaid and have a reminder not yet seen. The website "My hostel" badge and the app "My Stay" tab badge add it.
- **Access:** Pro or Partner (402 otherwise); only the hostel's owner or an admin acting for them (404 for anyone
  else); a resident marks seen only on their own stay (404 otherwise).
- **Privacy:** the account export lists the rent records and reminders on the person's stays. Reminders belong to the
  stay and go with it.
- **Not collection:** Hostels does not collect this rent. The resident card says to pay the hostel as usual and to tell
  the hostel if it is already paid.

## Data
`rent_reminders`: id, residency_id (cascade), month (`YYYY-MM`), sent_on (IST date), sent_by (user), message,
seen_at (nullable), created_at. Unique on (residency_id, month, sent_on). Additive migration.

## API
| Method | Path | Purpose |
|---|---|---|
| POST | `/owner/hostels/:id/rent/:rid/remind` | Remind one resident for `month`, with an optional `message` |
| POST | `/owner/hostels/:id/rent/remind` | Remind every eligible unpaid resident for `month`; returns `{ reminded, skipped }` |
| POST | `/me/residencies/:id/rent-reminders/seen` | Mark the stay's reminders seen |
| GET | `/owner/hostels/:id/rent` | Rows gain `inApp` and `reminder: { count, lastOn, seenAt }` |
| GET | `/me/residencies` | Each stay gains `rentDue[]` |
| GET | `/me/signals` | Gains `rentReminders` |

All three writes are under the `write` rate limit.

## Screens
- **Website, rent tracker:** "Remind in app" per unpaid row for residents on Hostels, next to the WhatsApp link;
  "Remind all unpaid in the app" with an optional message; per row "Reminded 22 Nov (2) · seen 23 Nov".
- **Website, resident:** a "Rent due" card on `/stay/[hostelId]` with "Got it"; a "Rent reminder" link per stay on
  `/stay`; the "My hostel" badge counts it.
- **App, rent tracker:** the same actions per row and for all unpaid, plus a WhatsApp button. The "Still unpaid" figure
  shows rupees outstanding (due less collected), as the website does.
- **App, resident:** the same card with "Got it" on the stay screen; a "Rent reminder" badge on the My Stay list; the
  tab badge counts it.

## Not in this PRP
- Automatic reminders on a due day (needs a per-hostel due date the specs do not define).
- Push notifications, SMS and e-mail (v1 out of scope; SMS is paid).
- Collecting rent online for owner-added residents.

## Success criteria
- [x] Remind one: unpaid only, current or past month inside the stay, accepted stays only, once a day → API tests
- [x] Remind all: reaches every eligible unpaid resident once a day, reports the count → API tests
- [x] The resident sees amounts and message; "Got it" marks seen; paying in full removes it → API tests
- [x] Signals count unseen unpaid reminded months → API tests
- [x] Free 402, other owners 404, residents 403 on owner routes, other residents 404 on seen → API tests
- [x] Two reminders at once leave one → API test
- [x] Export includes rent records and reminders → API test
- [x] Website: owner reminds in the app; resident sees the card and badge, taps Got it; owner sees it seen → e2e
- [x] App: owner reminds from the rent tracker; resident sees the card and taps Got it → app e2e

## Open questions
1. Should reminders go out automatically on a due day each month? Default: no; the owner sends them. A due day would
   be a new per-hostel setting.
