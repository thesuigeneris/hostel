name: "PRP-17: Flats and rooms to rent"
status: done (see LEDGER.md, PRP-17 section)
confidence: 7/10. It reuses what hostels already have (photo uploads, the review queue, request-a-visit). The risk is listing quality, so every listing is reviewed before it goes live and expires unless renewed.

## Goal
People renting out a flat, or a room in a shared flat, list it; people searching find it and ask to see it. Asked for by
the owner ("people who are searching for hostel / rooms / flats", "trusted listing, trusted folks"). Hostels stay as they
are; this adds a second kind of place.

## Rules
- **Who lists:** anyone signed in with a proven phone: an owner, or a tenant with a room to fill.
- **What:** a whole flat (1 RK, 1 BHK, 2 BHK, 3 BHK or more) or a room in a shared flat (private or shared). Title,
  area, map pin, rent per month, deposit, maintenance per month, furnishing (none, semi, full), available from, who it
  suits (anyone, working people, students, families), and for a room in a shared flat: women only, men only or anyone.
  Amenities, house rules, photos (the same upload pipeline as hostels). **No fields about religion, caste or community**;
  a listing that excludes people that way is refused at review and can be reported.
- **Review first:** a listing goes live only after an admin or field rep (PRP-13) approves it, as hostel listings do. It
  expires 30 days after going live unless the lister renews it, so stale listings don't linger.
- **Searching:** by area, kind, budget and move-in date, newest first. The exact address stays hidden; the area and an
  approximate pin show.
- **Asking to see it:** a seeker sends a request with a preferred date; the lister sees the seeker's name and phone and
  answers. The lister's own phone shows to a seeker only after the lister accepts.
- **Trust:** a "Visited by Hostels" badge when a field rep has seen the place and checked that the photos match.
- **No fees and no rent collection** in v1 (no prices are invented). Splitting rent once people move in is PRP-15.

## Not in this PRP
- Rental agreements (need a lawyer's template and each state's stamp duty and registration rules).
- Collecting rent or deposits, and the deposit guarantee (a later phase; needs a CA, a lawyer and six months of data).
- Brokers and brokerage.

## Success criteria
- [x] List, submit, review (admin and staff), go live, expire, renew → API test
- [x] Search filters and order; the exact address never appears in search or on the public page → API test
- [x] Request to see it; the lister's phone appears only after they accept → API test
- [x] Photos are the lister's own uploads → API test
- [x] Website and app: list a flat, it's approved, a seeker finds it and asks to see it → e2e (web and app)

## Open questions
1. Should tenants be allowed to list a room in a flat they rent (subletting may break their own agreement)? Default:
   yes, with a note that they must have their landlord's permission.
2. Should listings show the rent including maintenance, or separately? Default: separately, both visible.
3. "Why can't it be apt?" (owner, 2026-11-22). Default: a whole flat is shown as "Apartment (whole flat)" and
   summarised as "2 BHK apartment"; the section stays "Flats and rooms". The label is one line in `shared/src/flats.ts`.
