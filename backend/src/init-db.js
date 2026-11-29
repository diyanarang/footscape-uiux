import { initializeDatabase, db } from './db.js';
initializeDatabase();
console.log('Footscape SQLite schema is ready.');
db.close();
