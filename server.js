const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const db = require('./db');

const app = express();
const port = Number(process.env.PORT) || 3000;
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
const orderStatuses = ['placed', 'processing', 'shipped', 'delivered'];

app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));

function money(cents) {
    return Number((cents / 100).toFixed(2));
}

function publicProduct(product) {
    return {
        ...product,
        price: money(product.price_cents)
    };
}

function createError(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function requireText(value, field, maxLength) {
    if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > maxLength) {
        throw createError(400, `${field} is required and must be under ${maxLength} characters.`);
    }
    return value.trim();
}

function readProductInput(body) {
    const name = requireText(body.name, 'Name', 100);
    const brand = requireText(body.brand, 'Brand', 60);
    const category = requireText(body.category, 'Category', 40);
    const description = requireText(body.description, 'Description', 1000);
    const image = requireText(body.image, 'Image', 100);
    const price = Number(body.price);
    const stock = Number(body.stock);

    if (body.price === undefined || body.price === null || String(body.price).trim() === '' ||
        body.stock === undefined || body.stock === null || String(body.stock).trim() === '') {
        throw createError(400, 'Price and stock are required.');
    }
    if (!/^img\/products\/[a-z0-9-]+\.jpg$/i.test(image)) {
        throw createError(400, 'Image must point to a JPG inside img/products.');
    }
    if (!Number.isFinite(price) || price < 0 || price > 100000) {
        throw createError(400, 'Enter a valid product price.');
    }
    if (!Number.isInteger(stock) || stock < 0 || stock > 100000) {
        throw createError(400, 'Enter a valid stock quantity.');
    }

    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return { name, brand, category, description, image, slug, priceCents: Math.round(price * 100), stock };
}

function hashPassword(password, salt) {
    return crypto.scryptSync(password, salt, 64).toString('hex');
}

function passwordMatches(password, storedHash) {
    const [salt, expectedHash] = storedHash.split(':');
    const actualHash = Buffer.from(hashPassword(password, salt), 'hex');
    const expected = Buffer.from(expectedHash, 'hex');
    return actualHash.length === expected.length && crypto.timingSafeEqual(actualHash, expected);
}

function setSessionCookie(res, token) {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `store_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionLifetime / 1000}${secure}`);
}

function clearSessionCookie(res) {
    res.setHeader('Set-Cookie', 'store_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
}

function readCookie(req, name) {
    const cookies = req.headers.cookie || '';
    const cookie = cookies.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
    return cookie ? decodeURIComponent(cookie.slice(name.length + 1)) : null;
}

function currentUser(req) {
    const token = readCookie(req, 'store_session');
    if (!token) return null;

    return db.prepare(`
        SELECT users.id, users.name, users.email, users.role
        FROM sessions JOIN users ON users.id = sessions.user_id
        WHERE sessions.token_hash = ? AND sessions.expires_at > ?
    `).get(crypto.createHash('sha256').update(token).digest('hex'), Date.now()) || null;
}

function requireUser(req, res, next) {
    req.user = currentUser(req);
    if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
    next();
}

function requireAdmin(req, res, next) {
    req.user = currentUser(req);
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Administrator access is required.' });
    }
    next();
}

function startSession(userId, res) {
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
        tokenHash,
        userId,
        Date.now() + sessionLifetime
    );
    setSessionCookie(res, token);
}

function getCart(userId) {
    return db.prepare(`
        SELECT products.id, products.slug, products.name, products.brand, products.image,
            products.price_cents, products.stock, cart_items.quantity
        FROM cart_items JOIN products ON products.id = cart_items.product_id
        WHERE cart_items.user_id = ? ORDER BY products.name
    `).all(userId).map((item) => ({
        ...publicProduct(item),
        line_total: money(item.price_cents * item.quantity)
    }));
}

app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
});

app.get('/api/products', (req, res) => {
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim().slice(0, 40) : '';
    const sort = req.query.sort === 'price-asc' ? 'price_cents ASC' :
        req.query.sort === 'price-desc' ? 'price_cents DESC' : 'id ASC';
    const products = db.prepare(`
        SELECT * FROM products
        WHERE (? = '' OR name LIKE ? OR brand LIKE ? OR category LIKE ?)
          AND (? = '' OR category = ?)
        ORDER BY ${sort}
    `).all(search, `%${search}%`, `%${search}%`, `%${search}%`, category, category);

    res.json(products.map(publicProduct));
});

app.get('/api/products/:slug', (req, res) => {
    const product = db.prepare('SELECT * FROM products WHERE slug = ?').get(req.params.slug);
    if (!product) return res.status(404).json({ error: 'Product not found.' });
    res.json(publicProduct(product));
});

app.post('/api/auth/register', (req, res, next) => {
    try {
        const name = requireText(req.body.name, 'Name', 80);
        const email = requireText(req.body.email, 'Email', 254).toLowerCase();
        const password = req.body.password;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw createError(400, 'Enter a valid email address.');
        if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
            throw createError(400, 'Password must be between 8 and 128 characters.');
        }

        const salt = crypto.randomBytes(16).toString('hex');
        const result = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)').run(
            name, email, `${salt}:${hashPassword(password, salt)}`
        );
        startSession(result.lastInsertRowid, res);
        res.status(201).json({ id: result.lastInsertRowid, name, email, role: 'customer' });
    } catch (error) {
        if (error.code === 'ERR_SQLITE_ERROR' && error.errcode === 2067) {
            return res.status(409).json({ error: 'An account with this email already exists.' });
        }
        next(error);
    }
});

app.post('/api/auth/login', (req, res, next) => {
    try {
        const email = requireText(req.body.email, 'Email', 254).toLowerCase();
        const password = req.body.password;
        const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (!user || typeof password !== 'string' || !passwordMatches(password, user.password_hash)) {
            throw createError(401, 'Email or password is incorrect.');
        }

        startSession(user.id, res);
        res.json({ id: user.id, name: user.name, email: user.email, role: user.role });
    } catch (error) {
        next(error);
    }
});

app.get('/api/auth/me', (req, res) => {
    res.json({ user: currentUser(req) });
});

app.post('/api/auth/logout', (req, res) => {
    const token = readCookie(req, 'store_session');
    if (token) {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(
            crypto.createHash('sha256').update(token).digest('hex')
        );
    }
    clearSessionCookie(res);
    res.json({ message: 'Signed out.' });
});

app.get('/api/cart', requireUser, (req, res) => {
    res.json(getCart(req.user.id));
});

app.post('/api/cart', requireUser, (req, res, next) => {
    try {
        const slug = requireText(req.body.slug, 'Product', 100);
        const quantity = Number(req.body.quantity);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
            throw createError(400, 'Quantity must be between 1 and 20.');
        }
        const product = db.prepare('SELECT id, stock FROM products WHERE slug = ?').get(slug);
        if (!product) throw createError(404, 'Product not found.');
        const existing = db.prepare('SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ?')
            .get(req.user.id, product.id);
        if ((existing ? existing.quantity : 0) + quantity > product.stock) {
            throw createError(409, 'There is not enough stock for that quantity.');
        }

        db.prepare(`
            INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)
            ON CONFLICT(user_id, product_id) DO UPDATE SET quantity = quantity + excluded.quantity
        `).run(req.user.id, product.id, quantity);
        res.status(201).json(getCart(req.user.id));
    } catch (error) {
        next(error);
    }
});

app.post('/api/cart/bundle', requireUser, (req, res, next) => {
    try {
        if (!Array.isArray(req.body.items) || req.body.items.length < 1 || req.body.items.length > 10) {
            throw createError(400, 'Choose between 1 and 10 products.');
        }

        const quantities = new Map();
        for (const item of req.body.items) {
            const slug = requireText(item.slug, 'Product', 100);
            const quantity = Number(item.quantity);
            if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
                throw createError(400, 'Quantity must be between 1 and 20.');
            }
            quantities.set(slug, (quantities.get(slug) || 0) + quantity);
        }

        const items = [...quantities].map(([slug, quantity]) => {
            const product = db.prepare('SELECT id, stock FROM products WHERE slug = ?').get(slug);
            if (!product) throw createError(404, `Product ${slug} was not found.`);
            return { ...product, quantity };
        });

        const addBundle = db.transaction(() => {
            for (const item of items) {
                const existing = db.prepare('SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ?')
                    .get(req.user.id, item.id);
                if ((existing ? existing.quantity : 0) + item.quantity > item.stock) {
                    throw createError(409, 'There is not enough stock for one of the selected products.');
                }
            }
            const addItem = db.prepare(`
                INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)
                ON CONFLICT(user_id, product_id) DO UPDATE SET quantity = quantity + excluded.quantity
            `);
            for (const item of items) addItem.run(req.user.id, item.id, item.quantity);
        });

        addBundle();
        res.status(201).json(getCart(req.user.id));
    } catch (error) {
        next(error);
    }
});

app.put('/api/cart/:slug', requireUser, (req, res, next) => {
    try {
        const quantity = Number(req.body.quantity);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
            throw createError(400, 'Quantity must be between 1 and 20.');
        }
        const product = db.prepare('SELECT id, stock FROM products WHERE slug = ?').get(req.params.slug);
        if (!product) throw createError(404, 'Product not found.');
        if (quantity > product.stock) throw createError(409, 'There is not enough stock for that quantity.');

        const result = db.prepare('UPDATE cart_items SET quantity = ? WHERE user_id = ? AND product_id = ?')
            .run(quantity, req.user.id, product.id);
        if (result.changes === 0) throw createError(404, 'Item is not in your cart.');
        res.json(getCart(req.user.id));
    } catch (error) {
        next(error);
    }
});

app.delete('/api/cart/:slug', requireUser, (req, res) => {
    db.prepare(`
        DELETE FROM cart_items WHERE user_id = ?
        AND product_id = (SELECT id FROM products WHERE slug = ?)
    `).run(req.user.id, req.params.slug);
    res.json(getCart(req.user.id));
});

app.post('/api/orders', requireUser, (req, res, next) => {
    try {
        const items = getCart(req.user.id);
        if (items.length === 0) throw createError(400, 'Add an item to your cart before checkout.');

        const subtotal = items.reduce((sum, item) => sum + item.price_cents * item.quantity, 0);
        const coupon = typeof req.body.coupon === 'string' ? req.body.coupon.trim().toUpperCase() : '';
        const discount = coupon === 'STYLE10' ? Math.round(subtotal * 0.1) : 0;
        if (coupon && coupon !== 'STYLE10') throw createError(400, 'That coupon is not valid. Try STYLE10.');

        const placeOrder = db.transaction(() => {
            for (const item of items) {
                const stock = db.prepare('SELECT stock FROM products WHERE id = ?').get(item.id);
                if (!stock || stock.stock < item.quantity) {
                    throw createError(409, `${item.name} no longer has enough stock.`);
                }
            }

            const orderResult = db.prepare(`
                INSERT INTO orders (user_id, subtotal_cents, discount_cents, total_cents)
                VALUES (?, ?, ?, ?)
            `).run(req.user.id, subtotal, discount, subtotal - discount);
            const addItem = db.prepare(`
                INSERT INTO order_items (order_id, product_id, product_name, price_cents, quantity)
                VALUES (?, ?, ?, ?, ?)
            `);
            const reduceStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');

            for (const item of items) {
                addItem.run(orderResult.lastInsertRowid, item.id, item.name, item.price_cents, item.quantity);
                reduceStock.run(item.quantity, item.id);
            }
            db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);
            return orderResult.lastInsertRowid;
        });

        const orderId = placeOrder();
        res.status(201).json({ id: orderId, subtotal: money(subtotal), discount: money(discount), total: money(subtotal - discount) });
    } catch (error) {
        next(error);
    }
});

app.get('/api/orders', requireUser, (req, res) => {
    const orders = db.prepare(`
        SELECT id, subtotal_cents, discount_cents, total_cents, status, created_at
        FROM orders WHERE user_id = ? ORDER BY id DESC
    `).all(req.user.id).map((order) => ({
        ...order,
        subtotal: money(order.subtotal_cents),
        discount: money(order.discount_cents),
        total: money(order.total_cents),
        items: db.prepare(`
            SELECT product_name, price_cents, quantity
            FROM order_items WHERE order_id = ? ORDER BY id
        `).all(order.id).map((item) => ({ ...item, price: money(item.price_cents) }))
    }));
    res.json(orders);
});

app.get('/api/admin/orders', requireAdmin, (req, res) => {
    const orders = db.prepare(`
        SELECT orders.id, orders.subtotal_cents, orders.discount_cents, orders.total_cents,
            orders.status, orders.created_at, users.name AS customer_name, users.email AS customer_email
        FROM orders JOIN users ON users.id = orders.user_id
        ORDER BY orders.id DESC
    `).all().map((order) => ({
        ...order,
        subtotal: money(order.subtotal_cents),
        discount: money(order.discount_cents),
        total: money(order.total_cents),
        items: db.prepare(`
            SELECT product_name, price_cents, quantity
            FROM order_items WHERE order_id = ? ORDER BY id
        `).all(order.id).map((item) => ({ ...item, price: money(item.price_cents) }))
    }));
    res.json(orders);
});

app.put('/api/admin/orders/:id', requireAdmin, (req, res, next) => {
    try {
        const orderId = Number(req.params.id);
        if (!Number.isSafeInteger(orderId) || orderId < 1) {
            throw createError(400, 'Order ID must be a positive integer.');
        }
        const status = req.body && req.body.status;
        if (typeof status !== 'string' || !orderStatuses.includes(status)) {
            throw createError(400, 'Choose a valid order status.');
        }

        const result = db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, orderId);
        if (result.changes === 0) throw createError(404, 'Order not found.');
        res.json({ id: orderId, status });
    } catch (error) {
        next(error);
    }
});

app.get('/api/admin/products', requireAdmin, (req, res) => {
    res.json(db.prepare('SELECT * FROM products ORDER BY id DESC').all().map(publicProduct));
});

app.post('/api/admin/products', requireAdmin, (req, res, next) => {
    try {
        const product = readProductInput(req.body);
        const result = db.prepare(`
            INSERT INTO products (slug, name, brand, category, description, image, price_cents, stock)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(product.slug, product.name, product.brand, product.category, product.description,
            product.image, product.priceCents, product.stock);
        res.status(201).json(publicProduct(db.prepare('SELECT * FROM products WHERE id = ?').get(result.lastInsertRowid)));
    } catch (error) {
        if (error.code === 'ERR_SQLITE_ERROR' && error.errcode === 2067) return res.status(409).json({ error: 'A product with that name already exists.' });
        next(error);
    }
});

app.put('/api/admin/products/:slug', requireAdmin, (req, res, next) => {
    try {
        const product = readProductInput(req.body);
        const result = db.prepare(`
            UPDATE products SET slug = ?, name = ?, brand = ?, category = ?, description = ?,
                image = ?, price_cents = ?, stock = ? WHERE slug = ?
        `).run(product.slug, product.name, product.brand, product.category, product.description,
            product.image, product.priceCents, product.stock, req.params.slug);
        if (result.changes === 0) throw createError(404, 'Product not found.');
        res.json(publicProduct(db.prepare('SELECT * FROM products WHERE slug = ?').get(product.slug)));
    } catch (error) {
        if (error.code === 'ERR_SQLITE_ERROR' && error.errcode === 2067) return res.status(409).json({ error: 'A product with that name already exists.' });
        next(error);
    }
});

app.delete('/api/admin/products/:slug', requireAdmin, (req, res) => {
    const result = db.prepare('DELETE FROM products WHERE slug = ?').run(req.params.slug);
    if (result.changes === 0) return res.status(404).json({ error: 'Product not found.' });
    res.json({ message: 'Product deleted.' });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));
app.use('/data', (req, res) => res.sendStatus(404));
app.use('/img', express.static(path.join(__dirname, 'img')));
app.get([
    '/', '/index.html', '/shop.html', '/sproduct.html', '/cart.html',
    '/account.html', '/admin.html', '/about.html', '/blog.html', '/contact.html'
], (req, res) => {
    const page = req.path === '/' ? 'index.html' : req.path.slice(1);
    res.sendFile(path.join(__dirname, page));
});
app.get(['/style.css', '/app.css', '/script.js', '/store.js'], (req, res) => {
    res.sendFile(path.join(__dirname, req.path.slice(1)));
});
app.use((req, res) => res.status(404).send('Page not found.'));
app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong.' : error.message });
});

if (require.main === module) {
    app.listen(port, () => {
        console.log(`Threadline Store is running at http://localhost:${port}`);
    });
}

module.exports = { app, db };
