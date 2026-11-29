import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeDatabase } from './db.js';
import app from './app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '..', '.env') });
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be set to at least 32 characters in backend/.env');
initializeDatabase();
const port = Number(process.env.PORT || 4000);
app.listen(port, '0.0.0.0', () => console.log(`Footscape API listening at http://localhost:${port}`));
