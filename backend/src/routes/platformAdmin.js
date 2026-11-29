import {Router} from 'express';
import {db} from '../db.js';
import {requireAuth,requirePlatformAdmin} from '../middleware.js';

const router=Router();
router.use(requireAuth,requirePlatformAdmin);
const communityBase=`SELECT c.id,c.name,c.slug,c.description,c.location,c.format,c.skill,c.visibility,c.created_at AS createdAt,c.owner_id AS ownerId,u.name AS ownerName,u.email AS ownerEmail,
 (SELECT COUNT(*) FROM community_memberships cm WHERE cm.community_id=c.id) AS memberCount,
 (SELECT COUNT(*) FROM matches m WHERE m.community_id=c.id) AS matchCount
 FROM communities c JOIN users u ON u.id=c.owner_id`;

router.get('/me',(req,res)=>res.json({authorized:true}));
router.get('/overview',(req,res)=>{
 const users=db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
 const communities=db.prepare('SELECT COUNT(*) AS count FROM communities').get().count;
 const matches=db.prepare('SELECT COUNT(*) AS count FROM matches').get().count;
 const liveMatches=db.prepare("SELECT COUNT(*) AS count FROM matches WHERE lifecycle IN ('live','paused','half-time','extra-time','penalties') OR (lifecycle IS NULL AND status='live')").get().count;
 const recentUsers=db.prepare('SELECT id,name,email,created_at AS createdAt FROM users ORDER BY created_at DESC LIMIT 5').all();
 res.json({stats:{users,communities,matches,liveMatches},recentUsers});
});
router.get('/communities',(req,res)=>{
 const q=String(req.query.q||'').trim().slice(0,100),visibility=['public','private'].includes(req.query.visibility)?req.query.visibility:'';
 const clauses=[],params=[];if(q){clauses.push('(c.name LIKE ? OR c.location LIKE ? OR u.name LIKE ?)');params.push(`%${q}%`,`%${q}%`,`%${q}%`)}if(visibility){clauses.push('c.visibility=?');params.push(visibility)}
 const rows=db.prepare(`${communityBase}${clauses.length?' WHERE '+clauses.join(' AND '):''} ORDER BY c.created_at DESC`).all(...params);
 res.json({communities:rows});
});
router.get('/communities/:id',(req,res)=>{
 const community=db.prepare(`${communityBase} WHERE c.id=?`).get(req.params.id);
 if(!community)return res.status(404).json({error:'Community not found.'});
 const members=db.prepare('SELECT u.id,u.name,u.email,m.role,m.joined_at AS joinedAt FROM community_memberships m JOIN users u ON u.id=m.user_id WHERE m.community_id=? ORDER BY CASE m.role WHEN \'owner\' THEN 0 WHEN \'admin\' THEN 1 ELSE 2 END,u.name').all(community.id);
 const matches=db.prepare("SELECT id,title,date,time,lifecycle AS status,format,skill,max_players AS maxPlayers,fee_inr AS fee,created_at AS createdAt FROM matches WHERE community_id=? ORDER BY date DESC,time DESC").all(community.id);
 const posts=db.prepare('SELECT p.id,p.caption,p.created_at AS createdAt,u.name AS authorName FROM community_gallery_posts p JOIN users u ON u.id=p.author_id WHERE p.community_id=? ORDER BY p.created_at DESC').all(community.id);
 res.json({community,members,matches,galleryPosts:posts});
});
router.delete('/communities/:id',(req,res)=>{
 const community=db.prepare('SELECT id,name FROM communities WHERE id=?').get(req.params.id);
 if(!community)return res.status(404).json({error:'Community not found.'});
 db.prepare('DELETE FROM communities WHERE id=?').run(community.id);
 res.json({message:'Community and its associated content were deleted.',deletedCommunity:community});
});
router.get('/users',(req,res)=>{
 const q=String(req.query.q||'').trim().slice(0,100),like=`%${q}%`;
 const rows=db.prepare(`SELECT u.id,u.name,u.email,u.location,u.position,u.skill,u.created_at AS createdAt,
 (SELECT COUNT(*) FROM community_memberships cm WHERE cm.user_id=u.id) AS communityCount,
 (SELECT COUNT(*) FROM match_join_requests r JOIN matches m ON m.id=r.match_id WHERE r.user_id=u.id AND r.status='accepted' AND m.lifecycle='completed') AS matchesPlayed,
 u.is_platform_admin AS isPlatformAdmin
 FROM users u ${q?'WHERE u.name LIKE ? OR u.email LIKE ?':''} ORDER BY u.created_at DESC`).all(...(q?[like,like]:[]));
 res.json({users:rows.map(u=>({...u,isPlatformAdmin:Boolean(u.isPlatformAdmin)}))});
});
router.get('/users/:id',(req,res)=>{
 const user=db.prepare('SELECT id,name,email,location,position,skill,created_at AS createdAt,is_platform_admin AS isPlatformAdmin FROM users WHERE id=?').get(req.params.id);
 if(!user)return res.status(404).json({error:'User not found.'});
 const communities=db.prepare('SELECT c.id,c.name,c.slug,c.visibility,m.role,m.joined_at AS joinedAt FROM community_memberships m JOIN communities c ON c.id=m.community_id WHERE m.user_id=? ORDER BY m.joined_at DESC').all(user.id);
 const matches=db.prepare("SELECT m.id,m.title,m.date,m.time,m.lifecycle AS status,c.name AS communityName,r.status AS requestStatus,r.team FROM match_join_requests r JOIN matches m ON m.id=r.match_id JOIN communities c ON c.id=m.community_id WHERE r.user_id=? ORDER BY m.date DESC,m.time DESC LIMIT 30").all(user.id);
 res.json({user:{...user,isPlatformAdmin:Boolean(user.isPlatformAdmin)},communities,matches});
});
router.get('/matches',(req,res)=>{
 const q=String(req.query.q||'').trim().slice(0,100),status=['upcoming','live','paused','half-time','extra-time','penalties','completed','cancelled'].includes(req.query.status)?req.query.status:'';
 const clauses=[],params=[];if(q){clauses.push('(m.title LIKE ? OR c.name LIKE ?)');params.push(`%${q}%`,`%${q}%`)}if(status){clauses.push('m.lifecycle=?');params.push(status)}
 const matches=db.prepare(`SELECT m.id,m.title,m.date,m.time,m.lifecycle AS status,m.format,m.skill,m.max_players AS maxPlayers,m.fee_inr AS fee,c.id AS communityId,c.name AS communityName,
 (SELECT COUNT(*) FROM match_join_requests r WHERE r.match_id=m.id AND r.status='accepted') AS acceptedCount,
 (SELECT SUM(CASE WHEN e.type IN ('goal','penalty scored') AND e.team='A' THEN 1 WHEN e.type='own goal' AND e.team='B' THEN 1 ELSE 0 END) FROM match_events e WHERE e.match_id=m.id) AS scoreA,
 (SELECT SUM(CASE WHEN e.type IN ('goal','penalty scored') AND e.team='B' THEN 1 WHEN e.type='own goal' AND e.team='A' THEN 1 ELSE 0 END) FROM match_events e WHERE e.match_id=m.id) AS scoreB
 FROM matches m JOIN communities c ON c.id=m.community_id ${clauses.length?'WHERE '+clauses.join(' AND '):''} ORDER BY m.date DESC,m.time DESC LIMIT 300`).all(...params);
 res.json({matches:matches.map(m=>({...m,scoreA:m.scoreA||0,scoreB:m.scoreB||0}))});
});
export default router;
