const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'threadline-test-'));
process.env.APP_DB_PATH = path.join(temporaryDirectory, 'store.sqlite');

const { app, db } = require('../server');
let server;
let baseUrl;

before(async () => {
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    db.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

async function request(url, options = {}) {
    const response = await fetch(`${baseUrl}${url}`, options);
    const body = await response.json();
    return { response, body };
}

test('customers can register, shop, place an order, and manage account access', async () => {
    const products = await request('/api/products');
    assert.equal(products.response.status, 200);
    assert.equal(products.body.length, 16);
    assert.equal(products.body[0].image, 'img/products/f1.jpg');

    const guestCart = await request('/api/cart');
    assert.equal(guestCart.response.status, 401);

    const registration = await request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Test Shopper', email: 'shopper@example.com', password: 'secure-pass-123' })
    });
    assert.equal(registration.response.status, 201);
    const cookie = registration.response.headers.getSetCookie()[0].split(';')[0];

    const customerAdminAccess = await request('/api/admin/products', { headers: { Cookie: cookie } });
    assert.equal(customerAdminAccess.response.status, 403);
    const customerOrderAdminAccess = await request('/api/admin/orders', { headers: { Cookie: cookie } });
    assert.equal(customerOrderAdminAccess.response.status, 403);

    const duplicate = await request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ name: 'Test Shopper', email: 'shopper@example.com', password: 'secure-pass-123' })
    });
    assert.equal(duplicate.response.status, 409);

    const addToCart = await request('/api/cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ slug: 'classic-graphic-tee', quantity: 2 })
    });
    assert.equal(addToCart.response.status, 201);
    assert.equal(addToCart.body[0].quantity, 2);

    const invalidBundle = await request('/api/cart/bundle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
            items: [
                { slug: 'classic-graphic-tee', quantity: 20 },
                { slug: 'classic-graphic-tee', quantity: 20 }
            ]
        })
    });
    assert.equal(invalidBundle.response.status, 409);

    const order = await request('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ coupon: 'STYLE10' })
    });
    assert.equal(order.response.status, 201);
    assert.equal(order.body.subtotal, 59.98);
    assert.equal(order.body.discount, 6);
    assert.equal(order.body.total, 53.98);

    const history = await request('/api/orders', { headers: { Cookie: cookie } });
    assert.equal(history.body.length, 1);
    assert.equal(history.body[0].items[0].quantity, 2);

    const logout = await request('/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(logout.response.status, 200);
    const expiredSession = await request('/api/orders', { headers: { Cookie: cookie } });
    assert.equal(expiredSession.response.status, 401);
});

test('administrators can manage products and invalid image paths are rejected', async () => {
    const user = db.prepare('SELECT id FROM users WHERE email = ?').get('shopper@example.com');
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id);
    const salt = require('node:crypto').randomBytes(16).toString('hex');
    const passwordHash = require('node:crypto').scryptSync('secure-pass-123', salt, 64).toString('hex');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(`${salt}:${passwordHash}`, user.id);
    const login = await request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'shopper@example.com', password: 'secure-pass-123' })
    });
    const cookie = login.response.headers.getSetCookie()[0].split(';')[0];

    const orders = await request('/api/admin/orders', { headers: { Cookie: cookie } });
    assert.equal(orders.response.status, 200);
    assert.equal(orders.body.length, 1);
    assert.equal(orders.body[0].customer_email, 'shopper@example.com');
    assert.equal(orders.body[0].status, 'placed');

    const updateOrder = await request(`/api/admin/orders/${orders.body[0].id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ status: 'processing' })
    });
    assert.equal(updateOrder.response.status, 200);
    assert.equal(updateOrder.body.status, 'processing');

    const invalidOrderStatus = await request(`/api/admin/orders/${orders.body[0].id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ status: 'cancelled' })
    });
    assert.equal(invalidOrderStatus.response.status, 400);

    const customerOrder = await request('/api/orders', { headers: { Cookie: cookie } });
    assert.equal(customerOrder.body[0].status, 'processing');

    const invalidProduct = await request('/api/admin/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
            name: 'Bad image', brand: 'Threadline', category: 'Test',
            description: 'This image should be rejected.', image: '../server.js',
            price: 10, stock: 3
        })
    });
    assert.equal(invalidProduct.response.status, 400);

    const createdProduct = await request('/api/admin/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
            name: 'Test Overshirt', brand: 'Threadline', category: 'Shirts',
            description: 'An item created by the admin test.', image: 'img/products/n1.jpg',
            price: 55.5, stock: 4
        })
    });
    assert.equal(createdProduct.response.status, 201);
    assert.equal(createdProduct.body.price, 55.5);

    const privateDatabase = await fetch(`${baseUrl}/data/store.sqlite`);
    assert.equal(privateDatabase.status, 404);
});
