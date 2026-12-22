name: "PRP-25: Household money: where it was bought, budgets, spending insights, a price board and group orders"
status: done (see LEDGER.md, PRP-25 section; app verified on the web build)
confidence: 7/10. Builds on PRP-15 (household ledger) and PRP-18 (partner offers). Records only: money never moves through Hostels.

## Goal
A shared home already records who paid and who owes. This PRP answers the next questions a flat or a family asks:
where the money goes, whether a category is running over, which shop is cheapest for a thing the home buys often, and
how to put one order together for everyone and split it fairly. Partner offers appear next to the spending they match.

## Rules
- **Where it was bought:** an expense may name a merchant from a fixed list (Zepto, Blinkit, Instamart, BigBasket,
  Amazon, Flipkart, Swiggy, Zomato, a local shop, other). The names describe where a person shopped; they state no
  partnership and carry no logo.
- **Budgets:** any active member sets or clears a monthly budget per category. One budget per category per household.
- **Insights** for a month, from the household's own records only:
  - each category's spend this month, last month and its budget;
  - each merchant's spend and number of orders;
  - nudges, computed by one shared pure function so the website and the app say the same thing:

    | Nudge | Fires when |
    |---|---|
    | Over budget | spend is at or above the budget |
    | Near budget | spend is at or above 80% of the budget, and below it |
    | Category up | spend is at least 125% of last month and at least ₹500 more |
    | One shop | one merchant took at least ₹2,000 in at least 5 orders |
    | Month pace | current month only, from day 7: the projected month exceeds last month by more than 20% |
  - partner offers the person may already see (PRP-18 rules) whose spending category matches a category the household
    spent on that month, largest spend first, at most three. An admin sets an offer's category when adding it.
- **Price board:** members note a price they saw: item, merchant, price, how fast it arrives (in minutes, today,
  tomorrow, later). The board shows, per item, the latest price at each merchant and speed, the cheapest now (in
  minutes), the cheapest overall, and what waiting saves. Prices are typed by members; nothing is fetched from a shop.
  Only the member who noted a price removes it. Search ignores case, spacing and wildcard characters.
- **Group orders:** a member opens an order (title, merchant). Each member adds their own items while it is open; an
  item is removed by its member or by the order's creator. The creator places it with the delivery fee: one household
  expense is created with exact shares (each person's items plus an equal share of the fee), paid by the creator, with
  the merchant set. Placing refuses an empty order, an order no longer open, and an item of someone who has left. The
  creator may cancel an open order. The order shows what one delivery saves against each person ordering alone with
  the same fee. The order itself is placed by the creator in the shop's own app; Hostels holds no money.
- **Leaving:** a member who leaves, or deletes their account, has their items removed from open orders, and open orders
  they created are cancelled.

## Not in scope, with reasons
- **Live prices from quick-commerce apps:** none offers a public price or ordering API, and their terms restrict
  automated access. The route that is legitimate is ONDC as a buyer app, which needs registration and FSSAI display
  duties for food sellers.
- **Collecting money for a group order and paying the shop:** collecting funds on behalf of others is payment
  aggregation under the RBI Master Direction on Payment Aggregators and needs authorisation or a licensed partner.
- **Investment, tax or legal advice:** personalised investment advice needs SEBI Investment Adviser registration.
  The insights describe the household's own spending and never advise on investments or tax.
- **Brand promotions billed to brands:** offers appear once an admin adds a signed deal (PRP-18). Billing a brand
  happens outside the product.

## Data
- `household_expenses.merchant`: enum `expense_merchant`, nullable.
- `household_budgets`: household_id, category, amount (> 0), updated_by, updated_at; primary key (household_id, category).
- `household_prices`: id, household_id, item, item_key, merchant, price (> 0), delivery (enum `delivery_speed`),
  noted_by, noted_on, created_at; index (household_id, item_key, created_at).
- `household_group_orders`: id, household_id, title, merchant, status (`open`, `placed`, `cancelled`), delivery_fee
  (>= 0), created_by, expense_id, created_at, placed_at; index (household_id, created_at).
- `household_group_order_items`: id, order_id, member_id, item, amount (> 0), created_at; index (order_id).
- `offers.spend_category`: enum `expense_category`, nullable.
- Migration 0035. The privacy export adds the prices a person noted and the order items they added.

## API
| Method | Path | Purpose |
|---|---|---|
| PUT | `/households/:id/budgets/:category` | Set or replace the kind's budget with `{ amount }` |
| DELETE | `/households/:id/budgets/:category` | Clear the kind's budget; clearing one that is not set changes nothing |
| GET | `/households/:id/insights?month=` | Categories, merchants, nudges and matching offers |
| POST | `/households/:id/prices` | Note a price |
| GET | `/households/:id/prices?q=` | The board, newest items first, at most 50 |
| DELETE | `/households/:id/prices/:priceId` | Remove a price (who noted it) |
| GET | `/households/:id/group-orders` | Newest 20 orders with their items |
| POST | `/households/:id/group-orders` | Open an order |
| POST | `/households/:id/group-orders/:orderId/items` | Add my item |
| DELETE | `/households/:id/group-orders/:orderId/items/:itemId` | Remove an item |
| POST | `/households/:id/group-orders/:orderId/place` | Place with `{ deliveryFee }`: creates the expense |
| POST | `/households/:id/group-orders/:orderId/cancel` | Cancel an open order |

Everything answers 404 to anyone who is not an active member. A changed order state, a full order and placing an
empty order answer 409 `invalid_state`; an unknown kind in the path answers 400. Noting a price, opening an order and
adding an item count against the per-person write limit.

## Screens
- **Website:** the household page links to three pages: `/households/[id]/insights` (budgets, nudges, categories,
  shops, matching offers), `/households/[id]/prices` (one card per item: merchant tiles, prices as bars, a speed
  mark, and a "wait and save" line) and `/households/[id]/orders` (open orders with each person's items, place and
  cancel, placed orders with the split). The add-expense form gains "Where".
- **App:** the same three screens at `households/insights/[id]`, `households/prices/[id]` and `households/orders/[id]`,
  reached from links on the household screen; the add-expense form gains "Where".
- **Admin:** the offer form gains "Matches spending on".

## Tests
- Shared unit tests: price comparison (ties, no instant quote, one quote), item keys, nudges at each threshold and one
  rupee either side, group order shares (property: shares add up to the total for any items and fee).
- API tests per route: outsiders, a member who left, foreign ids, boundaries (empty, maximum, maximum plus one),
  blank and NUL text, wildcard search, a removed expense leaving insights, concurrent place and add, double place,
  a refusal partway through placing leaving no expense, leaving with open items.
- Browser journeys on the website and the app: note two prices and see the saving; open an order, two people add
  items, place it, and the split appears in who owes whom; set a budget and see the nudge.

## Open questions for the owner
- Which brands to approach for offers, and on what terms (PRP-18 admin fills them in once signed).
- Whether to register as an ONDC buyer app for live prices and orders.
- Whether to work with a licensed payment aggregator so a group order can be paid once and collected from members.
