import {db} from './db.js';

const email=String(process.argv[2]||'').trim().toLowerCase();
if(!email||!email.includes('@')){
 console.error('Usage: npm run promote-admin -- existing-account@email.com');
 process.exitCode=1;
}else{
 const user=db.prepare('SELECT id,name,email,is_platform_admin FROM users WHERE email=?').get(email);
 if(!user){console.error(`No existing Footscape account found for ${email}. Create the account first, then run this command again.`);process.exitCode=1}
 else if(user.is_platform_admin){console.log(`${user.email} already has the Platform Admin role.`)}
 else{db.prepare('UPDATE users SET is_platform_admin=1 WHERE id=?').run(user.id);console.log(`Platform Admin role granted to ${user.name} (${user.email}).`)}
}
db.close();
