import {db} from './db.js';
import {demotePlatformAdmin} from './platformAdminRoles.js';

if(!process.argv[2]){
 console.error('Usage: npm run demote-admin -- existing-account@email.com');
 db.close();
 process.exit(1);
}
const result=demotePlatformAdmin(process.argv[2]);
if(result.ok)console.log(result.message);
else{console.error(result.message);process.exitCode=1}
db.close();
