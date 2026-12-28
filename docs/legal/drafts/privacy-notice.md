# Privacy notice

> **DRAFT — not approved, not legal advice; for review by the operator and counsel.**
> Drafted 2026-12-28 from the code on `dev`, then brought up to date with the launch candidate the same day (proved
> email addresses, owners' plan bill notices, the free-tier hosting option). Do not publish until the operator and counsel approve it and every
> `[PLACEHOLDER]` is filled. What each statement rests on is listed in `docs/legal/README.md`.

Last updated: [DATE OF APPROVAL]

## 1. Who we are

[PLATFORM NAME] (the website at [SITE DOMAIN] and the Android app) is run by [OPERATOR LEGAL NAME], [REGISTERED
ADDRESS] ("we", "us"). We decide why and how your personal data is used on [PLATFORM NAME], so under India's Digital
Personal Data Protection Act, 2023 we are the Data Fiduciary for it.

Questions about your personal data, and requests to use your rights, go to: [PRIVACY CONTACT NAME OR ROLE],
[PRIVACY CONTACT EMAIL]. [IF A DATA PROTECTION OFFICER IS APPOINTED: name the officer here instead.]

[COUNSEL: confirm the operator's role for data that a hostel owner types in about their own residents (rent records,
deposits, residents added by phone). The owner may be a Data Fiduciary for that data and we its Data Processor; this
notice currently describes all of it as ours.]

## 2. What we collect and why

We collect only what you give us, what the service creates as you use it, and a few technical records. We do not
use advertising or analytics tools, and we do not sell personal data.

| What | When we get it | Why we use it |
|---|---|---|
| Mobile number | When you sign up or sign in | To identify your account and send your sign-in codes |
| Name | When you sign up; you can change it in your account | To show who you are to your hostel, and as first name and initial on reviews and listings |
| Email address (optional) | If you add it in your account | To send the notices in section 4, and only once you have confirmed it: we email the address a code, and send it nothing else until you enter that code in your account. A changed address must be confirmed again |
| Password (optional) | If you choose to sign in with one | Stored only as a one-way hash, never readable |
| Your role (resident, owner) | When you sign up | To show you the right screens |
| Plans, bills, payments and refunds | When you take a plan at a partner hostel, pay a bill, or are owed a refund | To bill you, record what you paid, and refund money we could not use |
| Food plan, diet (veg or non-veg), meal skips, room moves | When you choose them | To run your plan: the kitchen's headcount, skip credits, moves |
| Stays at a hostel | When a plan starts, or when a hostel owner adds you by phone (you can decline) | To show you are a real resident, which is what lets you review and report issues |
| Reviews, issues you report (with an optional photo), comments, "me too"s, board posts, likes, reports of posts or reviews | When you write them | To show them to the people described in section 3 |
| Visit requests | When you ask to visit a hostel | To pass your request, name and number to that hostel |
| Roommate profile: gender, whether you want same gender only, areas, budget, move-in month, food, smoking and sleep habits, occupation, languages, a note | Only if you make a roommate profile | To suggest people you might share a home with |
| Flats you list (address, map pin, rent, photos, description) and requests you send | Only if you use flats | To show your listing and pass requests between lister and seeker |
| Shared homes: members, what each paid and owes, prices you note, group orders, and a UPI ID if you choose to share one | Only if you join a shared home | To keep the shared balance. We do not move this money |
| Offers you claim | When you claim one | To give you the code once. Brands see only how many people claimed, never who |
| If you own a hostel: the listing, rooms, photos, contact and WhatsApp numbers, menus, team members, residents you add, rent and deposit records, expenses, plan and bills, payouts, partner application | When you enter them | To run your listing and the tools you use. Listing details and contact numbers are public |
| Your location | Only when you tap "Near me", and only if you allow it on your device | To sort hostels by distance. It is sent with that search and not saved to your account |
| Photos | When you upload one | We remove hidden data (such as GPS position and camera details) from every photo before saving it |
| Technical records | Each request to our servers | Security and keeping the service running: rate limits (kept as one-way codes, not as network addresses), sign-in sessions, and server logs (see section 6) |

We need your mobile number to give you an account; everything else is optional unless a feature needs it. We rely on
your consent, given when you sign up and when you choose to use each feature, and on the uses the law allows without
consent (for example, keeping financial records the law requires). [COUNSEL: confirm the legal basis per row and
whether a separate consent notice under Rule 3 of the DPDP Rules, 2025 is needed at sign-up.]

## 3. Who sees your data

- **Your hostel** (its owner, and team members the owner gives access) sees your name, number, stay, plan, food
  choices, bills, issues you report with your name, and board posts.
- **Other residents of your hostel** see your board posts and comments, and the issue list without your name. They see
  you in the resident directory only if you turn it on (name and room type, never your number).
- **Everyone** can see reviews (with your first name and initial and the months you lived there) and, for a hostel
  with at least three issues in 90 days, issue counts and response times, never their text.
- **Roommates and flats:** your number is shown to the other person only after a request between you is accepted.
- **Our admins** see what they need to review listings, moderate content, handle payments and help you.

We also use these service providers, who receive only what their job needs:

| Provider | What for | What they receive |
|---|---|---|
| MSG91 | Sign-in codes by text, and (if switched on) the notices in section 4 by text | Your mobile number and the message |
| Razorpay | Taking payments | The amount and bill reference from us; your payment details go straight to Razorpay in its checkout, never to us |
| [EMAIL PROVIDER] | Sending email notices, if switched on | Your email address and the message |
| [HOSTING PROVIDER], [SERVER LOCATION] | Running our servers and database | Everything we store |
| [PHOTO STORAGE PROVIDER, OR "none: photos are stored on our server"] | Storing photos | Photos |
| [BACKUP LOCATION PROVIDER] | Off-site copies of our database | Everything we store, encrypted [CONFIRM] |
| [SCHEDULER, IF ANY] | Starting our scheduled tasks (bills, reminders) at set times | No personal data |
| OpenStreetMap (or [MAP TILE PROVIDER]) | Map pictures on search and hostel pages | Your network address and the map area shown |
| unpkg | Delivers the map library to the app's map screens | Your device's network address |

Tapping a hostel's WhatsApp or call button opens WhatsApp or your phone app; what you share there is between you and
the hostel. We share data with authorities only when the law requires it.

[COUNSEL: confirm where each provider stores data and whether anything leaves India.]

[OPERATOR: which hosting rows apply depends on how the service is deployed, and is the operator's choice. If the
free-tier layout in `docs/DEPLOY-FREE.md` is used, the hosting, photo and scheduler rows above would name, once
confirmed with each provider's own terms: Render (runs our servers; region Singapore), which handles everything we
store while serving it; Supabase (database; region Singapore), which holds everything we store; Netlify (the website;
signed-in pages are produced in the United States, US East), which receives the pages you open, your session cookie and
your network address; Cloudflare R2 (photo storage; location chosen when the bucket is made), which holds photos; and
cron-job.org (starts the scheduled tasks), which receives no personal data. On that layout personal data is processed
in Singapore and the United States: COUNSEL to review the cross-border transfer before it is used for real people.]

## 4. Messages we send

- Sign-in codes by text, when you ask for one.
- A code by email to confirm your email address, when you add or change it and ask for one. It is valid for 15
  minutes.
- If your email address is confirmed or your number is proved by a sign-in code, and the server has email or text
  turned on: a new monthly bill, a bill that is overdue, a rent rise (sent at least 30 days before it applies), your
  plan being ended for unpaid bills, a scheduled move we had to cancel, and a payment we must refund.
- If you own a hostel on a paid plan, on the same conditions: a new plan bill, with its amount and due date, and a plan
  bill that is overdue.
- You can turn off bill reminders (new and overdue bills, owners' plan bills included) by email and by text in your
  account. The other notices change what you pay or where you live, or are the code you asked for, so they are always
  sent. Everything is also shown in the app.
- We do not send marketing messages.

## 5. Your rights and how to use them

| Right | How |
|---|---|
| **Get a copy of your data** | Website: Account → Your data → "Download my data". App: Profile → Your data. You get one file with everything we hold about you. What a hostel owner holds about other people (their residents, team, visitors) is on their owner pages, not in their file. Photos come as links that work for about an hour |
| **Correct it** | Change your name, email and reminder settings in your account (a new email address must be confirmed with the code we send to it). To change your mobile number or anything else, write to [PRIVACY CONTACT EMAIL] |
| **Delete your account** | Website: Account → Your data → "Delete my account". App: Profile → Your data. See section 6 for what happens |
| **Withdraw consent** | Turn off a feature (directory, roommate profile, reminders), delete what you posted, or delete your account. Withdrawing does not undo what was done before |
| **Nominate someone** | Write to [PRIVACY CONTACT EMAIL] to name a person who can use your rights if you die or cannot act yourself |
| **Complain** | Write to [PRIVACY CONTACT EMAIL]. We reply within [GRIEVANCE RESPONSE PERIOD — at most 90 days under Rule 14 of the DPDP Rules, 2025; shorter limits apply to some complaints, see the terms]. If you are not satisfied you may complain to the Data Protection Board of India |

When you write to us, send it from, or tell us, the mobile number on your account so we can find it. We may ask you to
confirm a code sent to that number.

You cannot delete your account in the app while a plan is running, a bill is due, we still owe you a refund, or you own
a hostel; the screen tells you which, and what to do first. Owner, staff and admin accounts are closed by writing to us.

## 6. How long we keep data

| Data | How long |
|---|---|
| Your account | Until you delete it |
| On deletion | Erased at once: your name, email, password, mobile number, board posts and replies, likes, visit requests, roommate profile and requests, flat requests, your flat listings' address, photos and text, offer claims, stored messages to you, any email confirmation code, and your sign-in sessions. Your name and number are also erased from your stays, hostel teams and shared homes |
| Kept after deletion, without your name or number | Reviews (shown as "Resident"), issues you reported and their comments, and the dates of your stays (the proof behind reviews) |
| Kept after deletion, linked to the nameless account | Plans, bills, payments, refunds, meal skips, moves and food plan changes, because the law requires financial records to be kept: [RETENTION PERIOD — counsel to confirm; today they are kept with no end date]. Also review flags, content reports and our admins' action log |
| Copies of notices sent to you | 180 days, then deleted (sooner if you delete your account). In the copy of an email confirmation message, the code is removed once the message has been sent, or could not be |
| Sign-in sessions | 30 days, or until you sign out |
| Sign-in codes | 5 minutes |
| Email confirmation codes | Usable for 15 minutes. Stored only as a one-way code, and removed when used, when a new code replaces it, when you change the address, or when you delete your account |
| Backups of our database | [BACKUP RETENTION — the backup script keeps 14 days on the server; off-site copies: CONFIRM]. A deleted account stays in backups until they expire |
| Server logs | [LOG RETENTION — not yet set; see the README] |

[COUNSEL: Rule 8(3) of the DPDP Rules, 2025 (in force from 13 May 2027) asks every Data Fiduciary to keep personal
data, traffic data and logs of processing for at least one year for the purposes in the Seventh Schedule. Some periods
above are shorter (notices 180 days, backups 14 days); confirm what must change before that date.]

## 7. Security

Sign-in codes, email confirmation codes and session tokens are stored only as one-way hashes; passwords as argon2id hashes. The website keeps
your session in a cookie your browser's scripts cannot read, and the connection is encrypted (HTTPS). Photos on issues
and board posts are private and shown only through links that expire. If a breach affects your data we will tell you
without delay, through the app or the contact details on your account, as the law requires.

## 8. Cookies and storage on your device

- **Website:** one cookie, `hostels_session`, set only when you sign in. It keeps you signed in for up to 30 days, is
  readable only by our server, and is deleted when you sign out. We set no advertising, analytics or tracking cookies.
- **Payments:** Razorpay's checkout opens only when you choose to pay, and may use its own cookies or storage under
  Razorpay's privacy policy.
- **App:** keeps your sign-in in your phone's secure storage. It asks for location only for "Near me", and for the
  camera or photos only when you add a photo.

## 9. Children

[OPERATOR DECISION: minimum age.] [PLATFORM NAME] is meant for adults. If you are under 18, a parent or lawful guardian
must [give consent / use the service for you]. [COUNSEL: the code does not ask anyone's age today. From 13 May 2027,
Rule 10 of the DPDP Rules, 2025 requires verifiable consent of a parent before processing a child's data. Hostels and
PGs often house students aged 17; decide how sign-up handles this before launch.]

## 10. Changes

When we change this notice we update the date above and, for a change that matters to you, tell you in the app before
it takes effect.
