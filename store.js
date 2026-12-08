const money = (amount) => `$${Number(amount).toFixed(2)}`;

async function api(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...(options.headers || {})
        }
    });
    const result = await response.json();
    if (!response.ok) {
        const error = new Error(result.error || 'The request could not be completed.');
        error.status = response.status;
        throw error;
    }
    return result;
}

function showToast(message, link) {
    let toast = document.querySelector('.store-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.className = 'store-toast';
        toast.setAttribute('role', 'status');
        document.body.append(toast);
    }

    toast.replaceChildren(document.createTextNode(message));
    if (link) {
        const anchor = document.createElement('a');
        anchor.href = link;
        anchor.textContent = ' Sign in';
        toast.append(anchor);
    }
    toast.classList.add('visible');
    window.clearTimeout(showToast.timeout);
    showToast.timeout = window.setTimeout(() => toast.classList.remove('visible'), 4000);
}

function addAccountLink() {
    const navbar = document.getElementById('navbar');
    if (!navbar || document.getElementById('account-nav') || navbar.querySelector('a[href="account.html"]')) return;

    const item = document.createElement('li');
    item.id = 'account-nav';
    const link = document.createElement('a');
    link.href = 'account.html';
    link.textContent = 'Account';
    item.append(link);
    const cart = document.getElementById('lg-bag');
    navbar.insertBefore(item, cart || null);
}

function makeProductCard(product) {
    const card = document.createElement('div');
    card.className = 'pro';

    const link = document.createElement('a');
    link.className = 'product-link';
    link.href = `sproduct.html?id=${encodeURIComponent(product.slug)}`;

    const image = document.createElement('img');
    image.src = product.image;
    image.alt = product.name;
    const details = document.createElement('div');
    details.className = 'des';
    const brand = document.createElement('span');
    brand.textContent = product.brand;
    const name = document.createElement('h5');
    name.textContent = product.name;
    const price = document.createElement('h4');
    price.textContent = money(product.price);
    details.append(brand, name, price);
    link.append(image, details);

    const add = document.createElement('button');
    add.className = 'add-to-cart';
    add.type = 'button';
    add.textContent = 'Add to cart';
    add.addEventListener('click', async () => {
        try {
            await api('/api/cart', {
                method: 'POST',
                body: JSON.stringify({ slug: product.slug, quantity: 1 })
            });
            showToast(`${product.name} added to your cart.`);
        } catch (error) {
            showToast(error.message, error.status === 401 ? 'account.html' : null);
        }
    });

    card.append(link, add);
    return card;
}

function renderProducts(container, products) {
    container.replaceChildren();
    if (products.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'store-message';
        empty.textContent = 'No products match your search.';
        container.append(empty);
        return;
    }
    products.forEach((product) => container.append(makeProductCard(product)));
}

async function initProductLists() {
    const sections = [...document.querySelectorAll('#product1')];
    if (sections.length === 0) return;

    const search = document.getElementById('product-search');
    const category = document.getElementById('category-filter');
    const sort = document.getElementById('sort-products');
    const resultCount = document.getElementById('product-count');

    async function loadProducts() {
        const query = new URLSearchParams();
        if (search && search.value.trim()) query.set('q', search.value.trim());
        if (category && category.value) query.set('category', category.value);
        if (sort && sort.value !== 'featured') query.set('sort', sort.value);

        const products = await api(`/api/products?${query.toString()}`);
        if (category && category.options.length === 1) {
            [...new Set(products.map((product) => product.category))].forEach((value) => {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = value;
                category.append(option);
            });
        }

        if (sections.length === 1) {
            renderProducts(sections[0].querySelector('.pro-container'), search ? products : products.slice(0, 4));
        } else {
            sections.forEach((section, index) => {
                const title = section.querySelector('h2')?.textContent.toLowerCase() || '';
                const selection = title.includes('new') ?
                    products.filter((product) => product.image.includes('/n')) :
                    products.filter((product) => product.image.includes('/f'));
                renderProducts(section.querySelector('.pro-container'), selection.slice(0, 8));
            });
        }
        if (resultCount) resultCount.textContent = `${products.length} products`;
    }

    if (search) search.addEventListener('input', () => {
        window.clearTimeout(initProductLists.searchTimer);
        initProductLists.searchTimer = window.setTimeout(() => loadProducts().catch((error) => showToast(error.message)), 200);
    });
    if (category) category.addEventListener('change', () => loadProducts().catch((error) => showToast(error.message)));
    if (sort) sort.addEventListener('change', () => loadProducts().catch((error) => showToast(error.message)));
    await loadProducts();
}

async function initProductPage() {
    const name = document.getElementById('product-name');
    if (!name) return;

    const productId = new URLSearchParams(window.location.search).get('id') || 'classic-graphic-tee';
    try {
        const product = await api(`/api/products/${encodeURIComponent(productId)}`);
        window.currentProduct = product;
        document.title = `${product.name} | Threadline`;
        document.getElementById('MainImg').src = product.image;
        document.getElementById('MainImg').alt = product.name;
        document.getElementById('product-category').textContent = `Home / ${product.category}`;
        name.textContent = product.name;
        document.getElementById('product-price').textContent = money(product.price);
        document.getElementById('product-description').textContent = product.description;
        document.getElementById('look-total').textContent = money(product.price);

        const recommendations = await api('/api/products');
        const choices = recommendations.filter((item) => item.slug !== product.slug).slice(0, 3);
        const options = document.getElementById('look-options');
        options.replaceChildren();
        choices.forEach((item) => {
            const label = document.createElement('label');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.className = 'look-item';
            checkbox.dataset.slug = item.slug;
            checkbox.dataset.price = item.price;
            checkbox.addEventListener('change', updateLookTotal);
            label.append(checkbox, document.createTextNode(` ${item.name} - ${money(item.price)}`));
            options.append(label);
        });

        document.getElementById('add-to-cart').addEventListener('click', async () => {
            const quantity = Number(document.getElementById('product-quantity').value);
            try {
                await api('/api/cart', {
                    method: 'POST',
                    body: JSON.stringify({ slug: product.slug, quantity })
                });
                showToast(`${product.name} added to your cart.`);
            } catch (error) {
                showToast(error.message, error.status === 401 ? 'account.html' : null);
            }
        });

        document.getElementById('add-look-to-cart').addEventListener('click', async () => {
            const items = [{ slug: product.slug, quantity: 1 }];
            document.querySelectorAll('.look-item:checked').forEach((checkbox) => {
                items.push({ slug: checkbox.dataset.slug, quantity: 1 });
            });
            try {
                await api('/api/cart/bundle', { method: 'POST', body: JSON.stringify({ items }) });
                showToast('Your outfit has been added to the cart.');
            } catch (error) {
                showToast(error.message, error.status === 401 ? 'account.html' : null);
            }
        });
    } catch (error) {
        name.textContent = 'Product unavailable';
        document.getElementById('product-description').textContent = error.message;
    }
}

function updateLookTotal() {
    let total = window.currentProduct ? window.currentProduct.price : 0;
    document.querySelectorAll('.look-item:checked').forEach((item) => {
        total += Number(item.dataset.price);
    });
    document.getElementById('look-total').textContent = money(total);
}

async function initCartPage() {
    const cartBody = document.getElementById('cart-items');
    if (!cartBody) return;

    const couponInput = document.getElementById('coupon-code');
    let cartItems = [];

    async function loadCart() {
        cartItems = await api('/api/cart');
        renderCart();
    }

    function renderCart() {
        cartBody.replaceChildren();
        let subtotal = 0;
        cartItems.forEach((item) => {
            subtotal += item.price * item.quantity;
            const row = document.createElement('tr');
            const removeCell = document.createElement('td');
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'remove-cart-item';
            remove.textContent = 'Remove';
            remove.setAttribute('aria-label', `Remove ${item.name}`);
            remove.addEventListener('click', async () => {
                try {
                    await api(`/api/cart/${encodeURIComponent(item.slug)}`, { method: 'DELETE' });
                    await loadCart();
                } catch (error) {
                    showToast(error.message);
                }
            });
            removeCell.append(remove);

            const imageCell = document.createElement('td');
            const image = document.createElement('img');
            image.src = item.image;
            image.alt = item.name;
            imageCell.append(image);

            const nameCell = document.createElement('td');
            nameCell.textContent = item.name;
            const priceCell = document.createElement('td');
            priceCell.textContent = money(item.price);
            const quantityCell = document.createElement('td');
            const quantity = document.createElement('input');
            quantity.type = 'number';
            quantity.min = '1';
            quantity.max = String(Math.min(20, item.stock));
            quantity.value = String(item.quantity);
            quantity.setAttribute('aria-label', `Quantity for ${item.name}`);
            quantity.addEventListener('change', async () => {
                try {
                    await api(`/api/cart/${encodeURIComponent(item.slug)}`, {
                        method: 'PUT',
                        body: JSON.stringify({ quantity: Number(quantity.value) })
                    });
                    await loadCart();
                } catch (error) {
                    showToast(error.message);
                    await loadCart();
                }
            });
            quantityCell.append(quantity);

            const subtotalCell = document.createElement('td');
            subtotalCell.textContent = money(item.line_total);
            row.append(removeCell, imageCell, nameCell, priceCell, quantityCell, subtotalCell);
            cartBody.append(row);
        });

        const code = couponInput.value.trim().toUpperCase();
        const discount = code === 'STYLE10' ? Math.round(subtotal * 10) / 100 : 0;
        document.getElementById('cart-subtotal').textContent = money(subtotal);
        document.getElementById('cart-total').textContent = money(subtotal - discount);
        if (cartItems.length === 0) {
            const row = document.createElement('tr');
            const cell = document.createElement('td');
            cell.colSpan = 6;
            cell.textContent = 'Your cart is empty. Visit the shop to find something you like.';
            row.append(cell);
            cartBody.append(row);
        }
    }

    document.getElementById('apply-coupon').addEventListener('click', () => {
        const message = document.getElementById('coupon-message');
        const code = couponInput.value.trim().toUpperCase();
        message.textContent = code === 'STYLE10' ? 'STYLE10 applied: 10% off.' :
            code ? 'Coupon not found. Try STYLE10.' : 'Enter a coupon code first.';
        renderCart();
    });

    document.getElementById('checkout-button').addEventListener('click', async () => {
        const message = document.getElementById('checkout-message');
        try {
            const order = await api('/api/orders', {
                method: 'POST',
                body: JSON.stringify({ coupon: couponInput.value })
            });
            message.textContent = `Demo order #${order.id} placed. Total: ${money(order.total)}.`;
            await loadCart();
        } catch (error) {
            message.textContent = error.message;
            if (error.status === 401) showToast(error.message, 'account.html');
        }
    });

    try {
        await loadCart();
    } catch (error) {
        cartBody.replaceChildren();
        document.getElementById('checkout-message').textContent = error.message;
        if (error.status === 401) showToast(error.message, 'account.html');
    }
}

async function initAccountPage() {
    const loginForm = document.getElementById('login-form');
    if (!loginForm) return;

    const message = document.getElementById('account-message');
    const orderSection = document.getElementById('order-history');

    async function loadAccount() {
        const response = await api('/api/auth/me');
        const user = response.user;
        document.getElementById('account-name').textContent = user ? `Signed in as ${user.name} (${user.role})` : 'You are not signed in.';
        document.getElementById('account-forms').hidden = Boolean(user);
        document.getElementById('signed-in-tools').hidden = !user;
        orderSection.hidden = !user;
        if (!user) return;

        const adminLink = document.getElementById('admin-dashboard-link');
        adminLink.hidden = user.role !== 'admin';
        const orders = await api('/api/orders');
        const list = document.getElementById('orders-list');
        list.replaceChildren();
        if (orders.length === 0) {
            list.textContent = 'No orders yet.';
            return;
        }
        orders.forEach((order) => {
            const card = document.createElement('article');
            card.className = 'order-card';
            const heading = document.createElement('h4');
            heading.textContent = `Order #${order.id} - ${order.status}`;
            const date = document.createElement('p');
            date.textContent = new Date(`${order.created_at}Z`).toLocaleString();
            const items = document.createElement('p');
            items.textContent = order.items.map((item) => `${item.product_name} x ${item.quantity}`).join(', ');
            const total = document.createElement('strong');
            total.textContent = `Total: ${money(order.total)}`;
            card.append(heading, date, items, total);
            list.append(card);
        });
    }

    async function submitAuth(event, endpoint) {
        event.preventDefault();
        const form = event.currentTarget;
        const values = Object.fromEntries(new FormData(form));
        try {
            await api(endpoint, { method: 'POST', body: JSON.stringify(values) });
            message.textContent = 'You are signed in.';
            form.reset();
            await loadAccount();
        } catch (error) {
            message.textContent = error.message;
        }
    }

    loginForm.addEventListener('submit', (event) => submitAuth(event, '/api/auth/login'));
    document.getElementById('register-form').addEventListener('submit', (event) => submitAuth(event, '/api/auth/register'));
    document.getElementById('logout-button').addEventListener('click', async () => {
        await api('/api/auth/logout', { method: 'POST' });
        message.textContent = 'You have signed out.';
        await loadAccount();
    });
    await loadAccount();
}

async function initAdminPage() {
    const form = document.getElementById('product-form');
    if (!form) return;

    const message = document.getElementById('admin-message');
    const list = document.getElementById('admin-products');
    const orderList = document.getElementById('admin-orders');
    const fields = ['name', 'brand', 'category', 'description', 'image', 'price', 'stock'];
    const orderStatuses = ['placed', 'processing', 'shipped', 'delivered'];
    let editingSlug = null;

    async function loadProducts() {
        const products = await api('/api/admin/products');
        list.replaceChildren();
        products.forEach((product) => {
            const row = document.createElement('article');
            row.className = 'admin-product';
            const title = document.createElement('strong');
            title.textContent = `${product.name} - ${money(product.price)} (${product.stock} in stock)`;
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.textContent = 'Edit';
            edit.addEventListener('click', () => {
                editingSlug = product.slug;
                fields.forEach((field) => form.elements[field].value = product[field]);
                document.getElementById('save-product').textContent = 'Save changes';
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.textContent = 'Delete';
            remove.addEventListener('click', async () => {
                if (!window.confirm(`Delete ${product.name}?`)) return;
                try {
                    await api(`/api/admin/products/${encodeURIComponent(product.slug)}`, { method: 'DELETE' });
                    message.textContent = 'Product deleted.';
                    await loadProducts();
                } catch (error) {
                    message.textContent = error.message;
                }
            });
            row.append(title, edit, remove);
            list.append(row);
        });
    }

    async function loadOrders() {
        const orders = await api('/api/admin/orders');
        orderList.replaceChildren();
        if (orders.length === 0) {
            orderList.textContent = 'No orders yet.';
            return;
        }

        orders.forEach((order) => {
            const row = document.createElement('article');
            row.className = 'admin-order';
            const details = document.createElement('div');
            const title = document.createElement('h3');
            title.textContent = `Order #${order.id}`;
            const customer = document.createElement('p');
            customer.textContent = `${order.customer_name} (${order.customer_email})`;
            const date = document.createElement('p');
            date.textContent = `Placed ${new Date(`${order.created_at}Z`).toLocaleString()}`;
            const items = document.createElement('p');
            items.textContent = order.items.map((item) => `${item.product_name} x ${item.quantity}`).join(', ');
            const total = document.createElement('strong');
            total.textContent = `Total: ${money(order.total)}`;
            details.append(title, customer, date, items, total);

            const statusControl = document.createElement('label');
            statusControl.className = 'admin-order-status';
            statusControl.append(document.createTextNode('Status'));
            const status = document.createElement('select');
            status.setAttribute('aria-label', `Update status for order ${order.id}`);
            orderStatuses.forEach((value) => {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = value.charAt(0).toUpperCase() + value.slice(1);
                status.append(option);
            });
            status.value = order.status;
            status.addEventListener('change', async () => {
                const previousStatus = order.status;
                status.disabled = true;
                try {
                    await api(`/api/admin/orders/${order.id}`, {
                        method: 'PUT',
                        body: JSON.stringify({ status: status.value })
                    });
                    message.textContent = `Order #${order.id} updated to ${status.value}.`;
                    await loadOrders();
                } catch (error) {
                    message.textContent = error.message;
                    status.value = previousStatus;
                    status.disabled = false;
                }
            });
            statusControl.append(status);
            row.append(details, statusControl);
            orderList.append(row);
        });
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(form));
        try {
            await api(editingSlug ? `/api/admin/products/${encodeURIComponent(editingSlug)}` : '/api/admin/products', {
                method: editingSlug ? 'PUT' : 'POST',
                body: JSON.stringify(values)
            });
            message.textContent = editingSlug ? 'Product updated.' : 'Product created.';
            editingSlug = null;
            form.reset();
            document.getElementById('save-product').textContent = 'Add product';
            await loadProducts();
        } catch (error) {
            message.textContent = error.message;
        }
    });

    document.getElementById('cancel-edit').addEventListener('click', () => {
        editingSlug = null;
        form.reset();
        document.getElementById('save-product').textContent = 'Add product';
        message.textContent = 'Edit cancelled.';
    });

    try {
        await Promise.all([loadProducts(), loadOrders()]);
    } catch (error) {
        message.textContent = `${error.message} Register an account, then promote it with the make-admin command in the README.`;
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    addAccountLink();
    try {
        await initProductLists();
        await initProductPage();
        await initCartPage();
        await initAccountPage();
        await initAdminPage();
    } catch (error) {
        showToast(error.message);
    }
});
