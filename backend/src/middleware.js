import jwt from 'jsonwebtoken';
import { db } from './db.js';

export function requireAuth(req, res, next) {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (!payload.jti || !db.prepare('SELECT 1 FROM sessions WHERE token_id=? AND user_id=?').get(payload.jti,payload.sub)) return res.status(401).json({ error: 'Your session has ended. Please log in again.' });
    req.user = { id: payload.sub };
    req.sessionId=payload.jti;
    next();
  } catch {
    return res.status(401).json({ error: 'Your session is invalid or has expired. Please log in again.' });
  }
}

export function optionalAuth(req,res,next){
  const token=req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if(token){try{const payload=jwt.verify(token,process.env.JWT_SECRET);if(payload.jti&&db.prepare('SELECT 1 FROM sessions WHERE token_id=? AND user_id=?').get(payload.jti,payload.sub)){req.user={id:payload.sub};req.sessionId=payload.jti}}catch{}}
  next();
}

export function requirePlatformAdmin(req,res,next){
  const row=db.prepare('SELECT is_platform_admin FROM users WHERE id=?').get(req.user?.id||'');
  if(!row)return res.status(401).json({error:'Account no longer exists.'});
  if(!row.is_platform_admin)return res.status(403).json({error:'Platform administrator access required.'});
  next();
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error?.name === 'ZodError') return res.status(400).json({ error: 'Please check the submitted fields.', details: error.issues.map(i => ({ field: i.path.join('.'), message: i.message })) });
  if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'That value is already in use.' });
  console.error(error);
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}
