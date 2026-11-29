import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth } from '../middleware.js';

const router = Router();
const userRow = db.prepare('SELECT id,name,email,location,position,skill,created_at,is_platform_admin FROM users WHERE id=?');
const userSchema = z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().email().max(200), password: z.string().min(8).max(100), location: z.string().trim().max(100).optional().default(''), position: z.string().trim().max(40).optional().default('Any position'), skill: z.string().trim().max(40).optional().default('Just for fun') });
const loginSchema = z.object({ email: z.string().trim().email(), password: z.string().min(1).max(100) });
function safeUser(row) { return { id: row.id, name: row.name, email: row.email, location: row.location, position: row.position, skill: row.skill, createdAt: row.created_at, isPlatformAdmin:Boolean(row.is_platform_admin) }; }
function issueToken(user) { const tokenId=randomUUID(), expiresIn=process.env.JWT_EXPIRES_IN||'7d',match=expiresIn.match(/^(\d+)([smhd])$/),scale={s:1,m:60,h:3600,d:86400};const seconds=match?Number(match[1])*scale[match[2]]:604800;db.prepare('INSERT INTO sessions(token_id,user_id,expires_at) VALUES(?,?,datetime(\'now\',?))').run(tokenId,user.id,`+${seconds} seconds`);return jwt.sign({}, process.env.JWT_SECRET, { subject: user.id, jwtid:tokenId, expiresIn }); }

router.post('/register', (req,res,next) => {
  try {
    const data = userSchema.parse(req.body);
    if (db.prepare('SELECT 1 FROM users WHERE email=?').get(data.email)) return res.status(409).json({ error: 'An account with this email already exists.' });
    const user = { ...data, id: randomUUID() };
    db.prepare('INSERT INTO users(id,name,email,password_hash,location,position,skill) VALUES(?,?,?,?,?,?,?)').run(user.id,user.name,user.email.toLowerCase(),bcrypt.hashSync(user.password,12),user.location,user.position,user.skill);
    return res.status(201).json({ user: safeUser(userRow.get(user.id)), token: issueToken(user) });
  } catch (error) { next(error); }
});
router.post('/login', (req,res,next) => {
  try {
    const data = loginSchema.parse(req.body);
    const row = db.prepare('SELECT * FROM users WHERE email=?').get(data.email.toLowerCase());
    if (!row || !bcrypt.compareSync(data.password,row.password_hash)) return res.status(401).json({ error: 'Email or password is incorrect.' });
    return res.json({ user: safeUser(row), token: issueToken(row) });
  } catch (error) { next(error); }
});
router.post('/logout', requireAuth, (req,res) => {db.prepare('DELETE FROM sessions WHERE token_id=?').run(req.sessionId);res.json({ message: 'You have been logged out.' })});
router.get('/me', requireAuth, (req,res) => {
  const row = userRow.get(req.user.id);
  if (!row) return res.status(401).json({ error: 'Account no longer exists.' });
  res.json({ user: safeUser(row) });
});
router.patch('/me',requireAuth,(req,res,next)=>{
  try{
    const schema=z.object({name:z.string().trim().min(2).max(80).optional(),location:z.string().trim().max(100).optional(),position:z.string().trim().max(40).optional(),skill:z.string().trim().max(40).optional()});
    const data=schema.parse(req.body);const fields=Object.entries(data);
    if(fields.length)db.prepare(`UPDATE users SET ${fields.map(([key])=>`${key}=?`).join(',')} WHERE id=?`).run(...fields.map(([,value])=>value),req.user.id);
    res.json({user:safeUser(userRow.get(req.user.id))});
  }catch(error){next(error)}
});
export default router;
