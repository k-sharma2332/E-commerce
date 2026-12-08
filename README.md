# Threadline Store

A full-stack clothing e-commerce demo for discovering products, building outfits, managing a cart, and placing orders. It includes customer accounts, inventory-aware checkout, and an admin dashboard for product and stock management.

**Stack:** HTML, CSS, browser JavaScript, Node.js, Express 5, and SQLite (`node:sqlite`).

## Project highlights

- Full-stack clothing store with customer authentication, product discovery, a shopping cart, and order placement and history.
- SQLite-backed inventory with transactional checkout to keep stock consistent.
- Admin dashboard for product and inventory management, plus an order queue with status updates from placed through delivered.
- Category-based outfit recommendations that bundle products in the cart.
- Automated API and workflow tests using Node.js's built-in test runner.

Customers can track their order status through their accounts. Checkout is a demo flow and does not process real payments or collect card details.

## Run locally

Requirements: Node.js 22.13 or newer.

```sh
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Run the tests with `npm test`.

The SQLite database and starter catalog are initialized automatically at `data/store.sqlite`.

## Demo workflow

1. Open **Account**, create an account, and sign in.
2. Browse or search the product catalog, add products, or use **Complete the look** on a product page.
3. Open the cart, update quantities, optionally apply `STYLE10`, and place a demo order.
4. See saved orders under **Account**.
5. To use the admin page, register your own account, then run `npm run make-admin -- your@email.com`. Sign in with that account and open **Admin dashboard** from Account.

Checkout records an order and reduces stock in SQLite. It does **not** process real payments or collect card details.

## What it demonstrates

- Product catalog backed by SQLite, with search, category filtering, and price sorting.
- Account registration and sign-in, salted password hashing, and HTTP-only session cookies.
- A database-backed cart with quantity and inventory checks.
- Atomic demo checkout, order history, and the `STYLE10` coupon.
- Admin-only product creation, editing, deletion, and stock updates.
- Admin order queue with status management.
- Category-based outfit bundles that add selected products to the cart together.
- API and workflow tests using Node's built-in test runner.

Checkout rechecks stock and creates the order while reducing inventory in a database transaction. Orders are available to the customer who placed them; the admin dashboard is for catalog and inventory management.

## Project map

- `server.js` — API routes, login/session checks, cart, checkout, admin permissions, and static page routing.
- `db.js` — SQLite schema and sample catalog.
- `store.js` — browser code for catalog rendering, forms, cart updates, and product bundles.
- `account.html`, `admin.html` — account, product-management, and order-processing pages.
- `test/store.test.js` — automated API workflow tests.

## API overview

- `GET /api/products`, `GET /api/products/:slug`
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/cart`, `POST /api/cart`, `POST /api/cart/bundle`, `PUT /api/cart/:slug`, `DELETE /api/cart/:slug`
- `POST /api/orders`, `GET /api/orders`
- Admin-only `GET /api/admin/orders`, `PUT /api/admin/orders/:id`
- Admin-only `GET`, `POST`, `PUT`, and `DELETE /api/admin/products`

This is a portfolio/demo application, not a production payment service. For a public deployment, configure HTTPS and secure environment settings, add deployment-specific protections and monitoring, and connect a payment provider using its hosted checkout.
