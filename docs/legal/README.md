# Legal text: drafts and how they get published

> **DRAFTS — not approved, not legal advice.** Nothing in `drafts/` is published. The website's `/privacy`, `/terms`
> and `/refunds` keep rendering `LegalPending` until the operator and counsel approve the text (`docs/GO-LIVE.md`,
> section 1, "Approved legal text").

| Draft | Becomes |
|---|---|
| [`drafts/privacy-notice.md`](drafts/privacy-notice.md) | `apps/web/app/privacy/page.tsx` |
| [`drafts/terms.md`](drafts/terms.md) | `apps/web/app/terms/page.tsx` |
| [`drafts/refunds.md`](drafts/refunds.md) | `apps/web/app/refunds/page.tsx` |

Drafted on 2026-12-28 from `dev` at `17b64e2`, then checked again the same day against the launch candidate
(`hardening/launch-candidate` at `7b99fcb`, which adds proved email addresses, owners' plan bill notices and the
free-tier layout). Every statement describes what the code does on that commit; if the code changes before approval,
check the rows below again.

## What each draft rests on

### Privacy notice

| Statement | Source in the repository |
|---|---|
| Data collected (account, plans, stays, reviews, issues, board, visits, roommates, flats, shared homes, offers, owner records) | `apps/api/src/db/schema.ts` (`users`, `subscriptions`, `invoices`, `residencies`, `roommateProfiles`, `flats`, `householdMembers`, …); the export in `apps/api/src/services/privacy.ts` (`exportMyData`) |
| Name, email and reminder settings can be changed; phone cannot | `updateMeSchema` in `packages/shared/src/schemas.ts`; `PATCH /me` in `apps/api/src/routes/auth.ts` |
| Mail only to a confirmed address; a code mailed to it, 15 minutes; a changed address unconfirmed again | `apps/api/src/services/email-proof.ts` (`EMAIL_CODE_TTL_MINUTES`, single use); `skipReason` in `apps/api/src/services/notifications.ts` ("email not proved"); `updateMe` in `apps/api/src/services/auth.ts` clears the proof and the code; `users.email_verified_at`, `email_codes` (migration `0039`) |
| Email code hashed; removed when used, replaced, on an address change or on deletion; hidden in the outbox copy once settled | `hashCode` and `verifyEmailCode` in `email-proof.ts`; `updateMe` in `auth.ts`; `deleteMyAccount` in `apps/api/src/services/privacy.ts`; `settle`/`forgetCode` in `apps/api/src/services/notification-dispatch.ts` |
| Owners' plan bill notices (new, overdue), which can be turned off | `owner_bill_issued`, `owner_bill_overdue` in `NOTIFICATION_KINDS` and `OPTIONAL_NOTIFICATION_KINDS` (`packages/shared/src/notifications.ts`); `generateOwnerInvoices` in `apps/api/src/services/plans.ts` |
| Password stored as argon2id; codes and tokens hashed; sessions 30 days; codes 5 minutes | `apps/api/src/db/schema.ts` (`passwordHash`, `sessions.tokenHash`), `SESSION_TTL_DAYS` in `apps/api/src/services/auth.ts`, `docs/security-review.md` "Login" |
| Photo metadata stripped | `stripMetadata` in `apps/api/src/lib/images.ts`; `docs/security-review.md` "Uploads" |
| Private issue and board photos, expiring links | `docs/security-review.md` "Private attachments" |
| Rate-limit keys are HMACs, not addresses | `apps/api/src/lib/rate-limit.ts`; `docs/security-review.md` "Rate limits" |
| Location only on "Near me", sent with the search | `apps/web/components/NearMe.tsx`, `apps/mobile/app/(tabs)/index.tsx` (`nearMe`), `apps/api/src/services/search.ts` |
| Who sees what (owner sees reporter names; residents see issues without names; directory opt-in; number shown after an accepted roommate or flat request; public review shows first name and initial) | `docs/superpowers/specs/2026-10-24-personas-addendum.md` sections 3–5; `apps/api/src/services/roommates.ts` and `flats.ts` (`phone: accepted ? …`); `firstNameAndInitial` in `packages/shared/src/resident.ts`, used by `services/residents.ts` |
| Transparency numbers only from 3 issues in 90 days | `TRANSPARENCY_MIN_ISSUES`, `TRANSPARENCY_WINDOW_DAYS` in `packages/shared/src/pricing.ts` |
| Offer brands see counts only | `apps/api/src/services/privacy.ts` (offer claims deleted, "each offer's count of claims stays"); `services/offers.ts` |
| Providers: MSG91, Razorpay, OpenStreetMap, unpkg | `LEGAL_PROVIDERS` in `packages/shared/src/legal.ts`, held to the code by `apps/web/test/legal.test.ts` |
| Email provider (SMTP) and MSG91 notice texts | `apps/api/src/lib/notify-drivers.ts`; `docs/GO-LIVE.md` section 2 |
| Messages sent, which can be turned off | `NOTIFICATION_KINDS`, `OPTIONAL_NOTIFICATION_KINDS` in `packages/shared/src/notifications.ts`; `skipReason` in `apps/api/src/services/notifications.ts` (texts only to a proved phone); `apps/web/app/account/page.tsx` ("Rent rises, a plan ending and refunds are always sent") |
| Export and deletion: where, what, blockers, what is kept | `docs/superpowers/specs/2026-11-13-account-deletion-and-export.md`; `exportMyData`, `blocker`, `deleteMyAccount` in `apps/api/src/services/privacy.ts`; `apps/web/app/account/page.tsx` ("Your data") |
| Notices kept 180 days | `KEEP_DAYS` in `apps/api/src/services/notifications.ts` |
| Backups kept 14 days on the server | `KEEP_DAYS` default in `deploy/backup.sh` |
| One cookie, `hostels_session`, httpOnly, up to 30 days; none for signed-out visitors on the legal pages | `startSession` in `apps/web/lib/api.ts`; `apps/web/e2e/legal.spec.ts` ("stores no cookie and nothing in browser storage") |
| No analytics or advertising tools | No such package or call found in `apps/web` or `apps/mobile` (searched 2026-12-28); `apps/web/lib/csp.ts` allows scripts only from the site and Razorpay |
| App: secure storage, location and camera only on use | `CLAUDE.md` "Mobile"; `apps/mobile/app.json` (`permissions`); `apps/mobile/lib/upload.ts` |

### Terms

| Statement | Source |
|---|---|
| Free listings vs verified partners; partner inspection | `docs/superpowers/specs/2026-10-12-hostels-platform-design.md` sections 1–3, 6 ("Listing", "Partner"); `partnerApplications` in `schema.ts` |
| Bill = rent + food − credits; no advance; billing month; 5 day lead; due on first day; 30 minute hold | Base spec section 4 "Money rules"; `computeBill`, `INVOICE_LEAD_DAYS`, `PENDING_SUBSCRIPTION_TTL_MINUTES` in `packages/shared/src/pricing.ts` |
| Skip cut-offs and cap; last month's credits not refunded | `SKIP_CUTOFFS`, `computeBill` in `pricing.ts`; base spec "Billing cycle" |
| Food plan change from first unpaid month | `docs/superpowers/specs/2026-11-13-food-plan-change.md` |
| Moves on first day of a month; cheaper move not cancellable once paid | Base spec "Move"; `moveDates` in `pricing.ts` |
| Rent rises after 30 days | `RENT_NOTICE_DAYS`, `rentAfterNotice` in `pricing.ts` |
| Overdue after 7 days; restrictions; two bills overdue may end the plan | `OVERDUE_GRACE_DAYS`, `OVERDUE_BILLS_TO_END_PLAN` in `pricing.ts`; base spec "Overdue" |
| Owner plans, first month free, 15 days overdue to Free, downgrade at end of paid month, Partner can't leave with residents | Addendum section 6; `OWNER_TRIAL_MONTHS`, `OWNER_DOWNGRADE_DAYS` in `pricing.ts`; `changePlan` in `apps/api/src/services/plans.ts` |
| Platform fee default 10%, set per hostel | `DEFAULT_PLATFORM_FEE_PCT` in `pricing.ts`; base spec "Payouts" |
| Review eligibility 14 days / 180 days; owner reply; admin hide; source label | `REVIEW_MIN_STAY_DAYS`, `REVIEW_WINDOW_AFTER_STAY_DAYS` in `pricing.ts`; addendum section 3; `docs/security-review.md` ("Public reviews now say how the reviewer's stay was confirmed") |
| "Recommended" order | `order.recommended` in `searchHostels`, `apps/api/src/services/search.ts` |
| No card data stored | `docs/superpowers/specs/2026-10-12-hostels-platform-design.md` "Pay a bill"; no card fields in `schema.ts` |

### Refunds

| Statement | Source |
|---|---|
| Cancel before first payment: cancelled at once, bill dropped, bed released | `cancelSubscription` in `apps/api/src/services/subscription-end.ts` |
| Cancel after start: ends with the last paid month (next month if prepaid); later unpaid bills dropped | `endWithPeriod` in `subscription-end.ts`; base spec "Cancel" |
| Paid months not refunded | No refund path for a cancelled plan exists in the code; base spec "Credits from the final period of a cancelled plan are not refunded in v1" |
| The six cases of a payment we refund | `REFUND_REASON_TEXT` in `packages/shared/src/format.ts`; `recordPaymentException` in `apps/api/src/services/refunds.ts` |
| Refund to the account paid from, within 7 days | `refundMessage` in `packages/shared/src/format.ts`; `REFUND_WITHIN_DAYS` in `pricing.ts` (marked there as not in the specs) |
| Refunds by hand | `markRefunded` in `refunds.ts`; `docs/GO-LIVE.md` section 5; `docs/security-review.md` "Refunds are manual" |
| Owner plan downgrade in trial is immediate | `changePlan` in `apps/api/src/services/plans.ts` |
| Rent records, deposits and shared homes are records only | Addendum "Rent tracker"; `apps/web/app/owner/hostels/[id]/residents/Deposits.tsx`; `householdMembers.upiId` comment in `schema.ts` |

## Facts the owner must supply

1. **Operator:** legal name, registered address, operating address, CIN and GSTIN where they exist, platform name and
   domain. Nothing in the repository gives these, and none is invented.
2. **Contacts:** a working support email; the privacy contact (or Data Protection Officer) for the privacy notice; the
   Grievance Officer's name, designation, email and address for the terms. Publish only once the mailboxes work.
3. **Providers:** the email (SMTP) provider, the hosting provider and server location, photo storage (server disk or an
   S3 bucket), where off-site backups go and whether they are encrypted, and the map tile provider if not OpenStreetMap.
   If the free-tier layout (`docs/DEPLOY-FREE.md`) is used, those rows are Render (API, Singapore), Supabase (database,
   Singapore), Netlify (website, signed-in pages rendered in US East), Cloudflare R2 (photos) and cron-job.org (job
   trigger, no personal data), listed as options in `FREE_TIER_HOSTS` (`packages/shared/src/legal.ts`). Data then
   leaves India (Singapore, United States): the provider table and the cross-border review must say so, and each
   provider's own terms and data processing agreement must be checked before real people's data goes there.
4. **Money:** confirm "months already paid are not refunded" for residents and owners; the refund period (7 days in the
   app today); who the accommodation agreement is with and who collects rent (`docs/GO-LIVE.md`, "Commercial
   decisions"); what receipt or GST invoice is issued; the Partner fee in the partner agreement.
5. **Retention:** how long bills and payments are kept after deletion (kept with no end today; the deletion spec's open
   question 1 notes about 8 years under tax law, for counsel to confirm); off-site backup retention; server log
   retention.
6. **Age:** the minimum age, and what happens for residents under 18.
7. **Liability cap, governing courts (city), and the date of approval.**

## Points found while drafting, for the owner and counsel

These are facts about the code, not changes made here; nothing in the code was changed.

1. **Provider list is incomplete.** `LEGAL_PROVIDERS` (`packages/shared/src/legal.ts`) names MSG91 for sign-in codes only
   and has no row for the email provider. Notices by text also go through MSG91 (`control.msg91.com/api/v5/flow` in
   `notify-drivers.ts`), and email goes through any SMTP host, which `apps/web/test/legal.test.ts` cannot see because it
   only reads `fetch('https://…')` calls. Add both before the pages are published.
2. **Export gap.** Roommate reports a person filed (`roommateReports.reporterId`) are not in `exportMyData` and are kept
   after deletion; flat reports are exported. Either add them or say so in the notice.
3. **Location in logs.** "Near me" puts the position (5 decimals) in the search address, and the API's request log
   (`hono/logger` in `apps/api/src/app.ts`, redacted only for invite tokens and `sig`) prints the path and query. Docker
   logging is not configured in `deploy/compose.prod.yml`, so how long that stays is unset. Consider redacting `lat` and
   `lng`, and set a log retention.
4. **Rule 8(3) of the DPDP Rules, 2025** (from 13 May 2027): a minimum of one year for personal data, traffic data and
   logs of processing, for the Seventh Schedule purposes. Today the notice outbox keeps 180 days and backups 14.
5. **Children.** No age is asked at sign-up; Rule 10 (verifiable parental consent) applies from 13 May 2027.
6. **Consent at sign-up.** Sign-in pages link the legal pages in the footer, but there is no separate notice or consent
   step. Rule 3 asks for a notice understandable on its own, with an itemised list and a way to withdraw consent.
7. **Email addresses** (resolved in the launch candidate): mail now goes only to an address proved by a mailed code
   (`docs/security-review.md`, "Notifications"). Existing addresses start unconfirmed, and nothing asks their holders to
   confirm them except the account page (`TODO.md`, "Proved email, still open").
8. **Paid priority in search.** "Recommended" ranks verified partners (a paid plan) first. The E-Commerce amendment of
   2026 (from 1 January 2027) asks that sponsored listings be labelled.
9. **Owner-entered resident data.** Whether the operator is Data Fiduciary or Processor for rent records, deposits and
   residents an owner adds decides who answers rights requests for them.
10. **Legal test expects `index: false`.** `apps/web/test/legal.test.ts` and `apps/web/e2e/legal.spec.ts` require the
    pages to stay out of search indexing; decide whether approved pages should be indexed and update the tests with it.

## Steps to publish (only after approval)

1. The operator supplies every fact above; counsel reviews and approves the three drafts in writing, with the date.
2. Fill every placeholder and remove every `[COUNSEL: …]`, `[OPERATOR …]` and `[CONFIRM]` note. `grep -n '\[' docs/legal/drafts/*.md`
   must show only Markdown links.
3. On a branch, replace `LegalPending` in each of `apps/web/app/{privacy,terms,refunds}/page.tsx` with the approved
   text and its "Last updated" date. Keep `LegalPending` for any page not yet approved.
4. Update `LEGAL_PROVIDERS` to match the providers the approved notice names (point 1), and extend
   `apps/web/test/legal.test.ts` so a provider can't be added to the code without the notice.
5. Show the same pages in the app where it links them (sign-in and profile screens, per `packages/shared/src/legal.ts`).
6. Run the full gate in `CLAUDE.md` ("Validation gates"), including `apps/web/e2e/legal.spec.ts`, and get the review in
   `docs/GO-LIVE.md` section 4 ("legal audit") before merging.
7. Tick "Approved legal text" in `docs/GO-LIVE.md` section 1.

## Review note: sources consulted (2026-12-28)

Official sources were used where they could be read; where only a secondary source gave the detail, it says so, and
counsel should check that point against the Gazette text.

- **DPDP Act, 2023 and DPDP Rules, 2025.** Rules notified 13 November 2025 as G.S.R. 846(E) (PIB, 14 November 2025:
  <https://pib.gov.in/PressReleasePage.aspx?PRID=2190655>; PwC alert naming G.S.R. 846(E): <https://www.pwc.in/research-insights/news_alert/regulatory-insights/meity-notifies-digital-personal-data-protection-rules-2025.html>). Commencement (rule 1, as
  reproduced at <https://dpdpa.com/dpdparules/rule1.html>, not an official site): rules 1, 2 and 17–21 on publication;
  rule 4 (consent managers) one year later (13 November 2026); rules 3, 5–16, 22 and 23 eighteen months later
  (13 May 2027). PIB confirms the 18-month phasing, the 90-day limit for rights requests, the published contact and
  parental consent. Rule texts used: rule 3 (notice), 7 (breach: users without delay, Board report within 72 hours),
  8(3) (one-year minimum), 9 (published contact), 10 (children), 14 (published means, at most 90 days), all as
  reproduced on dpdpa.com. **Status as of 2026-12-28:** a proposal to bring the main date forward to 13 November 2026
  was reported in February 2026 (S.S. Rana & Co., <https://ssrana.in/articles/meity-plans-to-cut-short-dpdp-compliance-timeline-and-notify-cross-border-restrictions-for-sdfs/>);
  a compliance tracker (<https://corpbridge.in/compliance/dpdp-updates>, last checked by its authors in October 2026)
  reports no such amendment notified, the Board not yet constituted, and a Removal of Difficulties Order of
  5 October 2026 (S.O. 5458(E)) that does not move 13 May 2027. These are secondary; MeitY's own pages could not be
  read for this check (the Digital India explanatory-note page returned no body text). **Counsel to confirm against the
  Gazette.**
- **IT (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021.** Grievance Officer, acknowledgement in 24
  hours, disposal in 15 days, 24-hour removal of intimate or impersonating content (PIB, 25 February 2021:
  <https://pib.gov.in/PressReleasePage.aspx?PRID=1700749>). The 2022 amendment (notified 28 October 2022): terms in
  English or an Eighth Schedule language, a yearly reminder, 72 hours for certain removal requests, appeal to the
  Grievance Appellate Committee within 30 days (Nishith Desai Associates,
  <https://www.nishithdesai.com/fileadmin/user_upload/Html/Hotline/Technology_Law_Hotline_M_Nov0322.htm>; secondary).
- **Consumer Protection (E-Commerce) Rules, 2020** (text at PRS:
  <https://prsindia.org/files/bills_acts/bills_parliament/2021/Consumer%20Protection%20(E-Commerce)%20Rules,%202020.pdf>):
  services included; rule 4 (legal name, addresses, customer care and grievance officer; acknowledgement in 48 hours and
  redress in one month; no cancellation charges unless the entity bears similar ones; explicit consent, no pre-ticked
  boxes; refunds in a reasonable time); rule 5 (marketplace seller details; ranking parameters). **Amendment Rules,
  2026**, in force 1 January 2027 (Department of Consumer Affairs press release of 10 September 2026, as hosted at
  <https://www.livelaw.in/pdf_upload/2026/09/15/press-release-press-information-bureau-700276.pdf>): labelled sponsored
  listings, no misleading ranking, a copy of the recorded complaint, joining the National Consumer Helpline
  convergence, a yearly dark-patterns self-audit.
- **RBI Master Direction on Regulation of Payment Aggregators** (15 September 2025, updated 11 November 2026:
  <https://rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12896>): refunds to the original method of payment unless the
  payer asks otherwise (¶10(f)); merchant agreements cover refunds, returns and grievances (¶8(b)); card data not stored
  by merchants (Annexure 1, ¶2.1). This is why the drafts say refunds go to the account paid from and that we never
  store card details.
- **Razorpay website requirements** (<https://razorpay.com/docs/payments/dashboard/account-settings/business-website-details/?preferred-country=IN>):
  terms, privacy, cancellation and refunds, contact, pricing and shipping pages for activation. The platform ships
  nothing, so a shipping page would say that no goods are delivered [CONFIRM with Razorpay at activation].
