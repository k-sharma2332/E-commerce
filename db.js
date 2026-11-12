const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const databasePath = process.env.APP_DB_PATH || path.join(__dirname, 'data', 'store.sqlite');
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new DatabaseSync(databasePath);
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
db.transaction = (callback) => (...args) => {
    db.exec('BEGIN');
    try {
        const result = callback(...args);
        db.exec('COMMIT');
        return result;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
};

db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        brand TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL,
        image TEXT NOT NULL,
        price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
        stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS cart_items (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
        PRIMARY KEY (user_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        subtotal_cents INTEGER NOT NULL,
        discount_cents INTEGER NOT NULL DEFAULT 0,
        total_cents INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'placed',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS order_items (
        id INTEGER PRIMARY KEY,
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
        product_name TEXT NOT NULL,
        price_cents INTEGER NOT NULL,
        quantity INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS orders_user_date ON orders(user_id, created_at DESC);
`);

const products = [
    ['classic-graphic-tee', 'Classic Graphic Tee', 'Threadline', 'T-Shirts', 'A soft everyday cotton tee with a relaxed, easy-to-style fit.', 'f1.jpg', 2999, 24],
    ['minimal-print-tee', 'Minimal Print Tee', 'Threadline', 'T-Shirts', 'A lightweight printed tee made for comfortable everyday wear.', 'f2.jpg', 2799, 18],
    ['weekend-cotton-tee', 'Weekend Cotton Tee', 'Threadline', 'T-Shirts', 'A breathable cotton staple with a clean, versatile look.', 'f3.jpg', 2499, 20],
    ['city-graphic-tee', 'City Graphic Tee', 'Threadline', 'T-Shirts', 'A city-inspired graphic and a comfortable regular fit.', 'f4.jpg', 3199, 15],
    ['essential-white-tee', 'Essential White Tee', 'Threadline', 'T-Shirts', 'An easy-to-pair wardrobe essential in soft cotton.', 'f5.jpg', 2299, 30],
    ['everyday-stripe-tee', 'Everyday Stripe Tee', 'Threadline', 'T-Shirts', 'A casual striped tee that works across seasons.', 'f6.jpg', 2699, 17],
    ['relaxed-fit-tee', 'Relaxed Fit Tee', 'Threadline', 'T-Shirts', 'A roomy fit and smooth fabric for all-day comfort.', 'f7.jpg', 2899, 12],
    ['heritage-logo-tee', 'Heritage Logo Tee', 'Threadline', 'T-Shirts', 'A classic logo tee inspired by timeless streetwear.', 'f8.jpg', 3099, 14],
    ['linen-weekend-shirt', 'Linen Weekend Shirt', 'Threadline', 'Shirts', 'A light, easy-layering shirt for relaxed weekends.', 'n1.jpg', 4299, 11],
    ['everyday-overshirt', 'Everyday Overshirt', 'Threadline', 'Shirts', 'A versatile overshirt that layers easily over a tee.', 'n2.jpg', 4999, 9],
    ['soft-check-shirt', 'Soft Check Shirt', 'Threadline', 'Shirts', 'A soft checked shirt with a comfortable everyday fit.', 'n3.jpg', 4599, 10],
    ['classic-button-shirt', 'Classic Button Shirt', 'Threadline', 'Shirts', 'A polished button shirt that can be dressed up or down.', 'n4.jpg', 4799, 8],
    ['lightweight-layer-shirt', 'Lightweight Layer Shirt', 'Threadline', 'Shirts', 'A breathable layer for changing weather and easy outfits.', 'n5.jpg', 4499, 7],
    ['modern-casual-shirt', 'Modern Casual Shirt', 'Threadline', 'Shirts', 'A clean-cut casual shirt with a modern silhouette.', 'n6.jpg', 4699, 13],
    ['textured-cotton-shirt', 'Textured Cotton Shirt', 'Threadline', 'Shirts', 'Textured cotton gives this everyday shirt a little extra character.', 'n7.jpg', 4899, 6],
    ['weekend-flannel-shirt', 'Weekend Flannel Shirt', 'Threadline', 'Shirts', 'A soft flannel layer for comfortable off-duty outfits.', 'n8.jpg', 5199, 5]
];

const addProduct = db.prepare(`
    INSERT OR IGNORE INTO products (slug, name, brand, category, description, image, price_cents, stock)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);

const seedProducts = db.transaction(() => {
    for (const product of products) {
        addProduct.run(...product.slice(0, 5), `img/products/${product[5]}`, ...product.slice(6));
    }
});

seedProducts();

module.exports = db;
