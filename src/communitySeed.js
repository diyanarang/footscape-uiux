import {communities} from './data.js';

export const seededCommunities = communities.map((c,i)=>({
  ...c,
  slug:c.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''),
  visibility:i===3?'private':'public',
  format:i===0?'7-a-side':'5-a-side',
  skill:i===3?'All levels':'Intermediate',
  ownerId:i===0?'demo':`host-${i}`,
  ownerName:i===0?'Aarav Kapoor':['Nisha Rao','Rohan Desai','Meera Shah'][i-1],
  inviteCode:['FOOT-7K2P9X','FOOT-3B8L1M','FOOT-9Q4D6A','FOOT-2T5K8N'][i],
  inviteActive:true,inviteExpiry:'',inviteLimit:'',inviteUses:i===0?4:1,
  allowMemberInvites:i!==3,
  members:i===0?[
    {id:'demo',name:'Aarav Kapoor',role:'owner',goals:12,assists:7,matches:18,wins:11,mvps:2},
    {id:'p1',name:'Arjun Mehta',role:'moderator',goals:18,assists:9,matches:21,wins:14,mvps:4},
    {id:'p2',name:'Rahul Verma',role:'member',goals:14,assists:13,matches:20,wins:12,mvps:2},
    {id:'p3',name:'Aman Sharma',role:'member',goals:11,assists:5,matches:15,wins:9,mvps:1},
    {id:'p4',name:'Nisha Rao',role:'member',goals:7,assists:12,matches:19,wins:13,mvps:3}
  ]:[...(i===1||i===2?[{id:'demo',name:'Aarav Kapoor',role:'member',goals:4,assists:6,matches:9,wins:5,mvps:1}]:[]),...Array.from({length:4},(_,j)=>({id:`${c.id}-p${j}`,name:['Kabir Shah','Devika Nair','Ishaan Patel','Sara Thomas'][(j+i)%4],role:j===0?'moderator':'member',goals:7+j*2,assists:5+j,matches:10+j*2,wins:6+j,mvps:j%2}))],
  requests:i===3?[{id:'req-1',name:'Ananya Menon',email:'ananya@email.com'},{id:'req-2',name:'Vikram Joshi',email:'vikram@email.com'}]:[],
  activity:[{id:`act-${i}`,text:i===0?'Aarav started managing this community':'A new match was added to the calendar',when:'2 days ago'}]
}));

