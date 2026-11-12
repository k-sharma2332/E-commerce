const db = require('../db');

const email = process.argv[2];

if (!email) {
    console.error('Usage: npm run make-admin -- your@email.com');
    process.exitCode = 1;
} else {
    const result = db.prepare("UPDATE users SET role = 'admin' WHERE email = ?").run(email.toLowerCase());
    if (result.changes === 0) {
        console.error('No account found. Register that email in the store first.');
        process.exitCode = 1;
    } else {
        console.log(`${email} can now use the admin dashboard.`);
    }
}
