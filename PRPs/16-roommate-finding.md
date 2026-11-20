name: "PRP-16: Finding a roommate, safely"
status: planned (see LEDGER.md)
confidence: 7/10. The matching is simple and testable. The risk is safety: strangers deciding where to live together, so contact details stay hidden until both people say yes.

## Goal
People looking for someone to share a flat or a room find compatible roommates. Asked for by the owner (2026-11-19/20:
"folks could find their roommates easily", "people who wanna share the rent of the flat"). The v1 spec listed roommate
matching as out of scope; the owner has now asked for it. `docs/product/future-enhancements.md` sketches it.

## Rules
- **Opt-in profile.** Only people who make a "looking for a roommate" profile are listed. Shown: first name and initial,
  areas wanted (up to 3), budget for their share, move-in month, and lifestyle: food (veg, non-veg, any), smoking (no,
  outside only, yes), sleep (early, late, flexible), occupation (student, working, other), up to 3 languages, and a
  short note. **Never shown: phone number, full name, exact address.**
- **Only people with a profile and a proven phone can browse** others, which keeps casual scraping out.
- **Gender, safely.** A person states their gender (woman, man, another, or prefer not to say) and whether they'll live
  only with the same gender. If either person wants same-gender only, they're shown to each other only when both
  stated the same gender. "Prefer not to say" is never matched with a same-gender-only person.
- **Matching:** hard filters first (an area in common; budgets within 25% of each other; move-in within two months;
  the gender rule; not blocked); then a compatibility score (food 3, smoking 3, sleep 2, occupation 1, a shared
  language 1), best first, newest breaking ties.
- **Connecting:** "Ask to connect" with a short note. The other person accepts or declines. Only after accepting do both
  see each other's phone (and a WhatsApp link). A decline is silent. At most 10 new requests a day per person.
- **Safety tools:** block (they disappear from each other, both ways, and open requests close), report (goes to the admin
  moderation queue; an admin can hide the profile), pause or delete my profile any time.
- **Next step:** two people who connect can start a shared home together (PRP-15).
- **Privacy:** my export includes my profile and requests; deleting my account deletes my profile and requests.

## Not in this PRP
- In-app chat (out of scope in v1; people talk on phone or WhatsApp once both accept).
- ID checks (Aadhaar KYC is out of scope). The profile says plainly that Hostels doesn't verify identity.
- Roommate matching inside a hostel's shared rooms (a later PRP for partner hostels).

## Success criteria
- [ ] Only profiled, verified people can browse; listings never include a phone → API test
- [ ] Hard filters and the gender rule hold, including "prefer not to say" → shared unit test + API test
- [ ] Scores order the list as specified → shared unit test
- [ ] Phones are shown only after both accept; decline is silent; the daily cap holds → API test
- [ ] Block hides both ways and closes requests; report reaches the admin queue; hide removes the profile → API test
- [ ] Export and deletion include the profile and requests → API test
- [ ] Website and app: make a profile, find a match, connect, see the number → e2e (web and app)

## Open questions
1. Should students and working people be shown to each other by default? Default: yes, occupation only scores.
2. How long does an unanswered request stay open? Default: 14 days, then it closes quietly.
