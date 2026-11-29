import {db} from './db.js';

export function demotePlatformAdmin(inputEmail){
 const email=String(inputEmail||'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return {ok:false,code:'invalid-email',message:'Provide a valid existing account email address.'};
 const demote=db.transaction(()=>{
  const user=db.prepare('SELECT id,name,email,is_platform_admin FROM users WHERE email=?').get(email);
  if(!user)return {ok:false,code:'not-found',message:`No existing Footscape account found for ${email}.`};
  if(!user.is_platform_admin)return {ok:true,code:'already-normal',message:`${user.email} is already a normal user; no changes were made.`};
  const adminCount=db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_platform_admin=1').get().count;
  if(adminCount<=1)return {ok:false,code:'last-admin',message:`${user.email} is the last Platform Admin. Promote another existing account before demoting this one.`};
  db.prepare('UPDATE users SET is_platform_admin=0 WHERE id=? AND is_platform_admin=1').run(user.id);
  return {ok:true,code:'demoted',message:`Platform Admin role removed from ${user.name} (${user.email}). The account and community roles were left unchanged.`};
 });
 return demote.immediate();
}
