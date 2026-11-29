import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware.js';

const router=Router();
router.use(requireAuth);

router.get('/',(req,res)=>{
 const userId=req.user.id,items=[];
 const requests=db.prepare(`SELECT r.id,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,r.user_id AS playerId,
  u.name AS playerName,m.id AS matchId,m.title AS matchTitle,m.organizer_id AS organizerId,c.visibility,c.id AS communityId
  FROM match_join_requests r JOIN matches m ON m.id=r.match_id JOIN communities c ON c.id=m.community_id JOIN users u ON u.id=r.user_id
  WHERE r.user_id=? OR m.organizer_id=? OR EXISTS(SELECT 1 FROM community_memberships cm WHERE cm.community_id=c.id AND cm.user_id=? AND cm.role IN ('owner','admin'))
  ORDER BY r.updated_at DESC LIMIT 100`).all(userId,userId,userId);
 for(const row of requests){
  if(row.visibility==='private'&&row.playerId!==userId&&row.organizerId!==userId&&!db.prepare('SELECT 1 FROM community_memberships WHERE community_id=? AND user_id=?').get(row.communityId,userId))continue;
  const manager=row.organizerId===userId||Boolean(db.prepare("SELECT 1 FROM community_memberships WHERE community_id=? AND user_id=? AND role IN ('owner','admin')").get(row.communityId,userId));
  const viewerIsPlayer=row.playerId===userId;
  if(viewerIsPlayer||manager)items.push({id:`request-${row.id}-submitted`,type:'request',title:viewerIsPlayer?'Match request sent':'New match request',text:viewerIsPlayer?`Your request for ${row.matchTitle} was submitted.`:`${row.playerName} requested to join ${row.matchTitle}.`,createdAt:row.createdAt,matchId:row.matchId,read:false});
  if(['accepted','rejected'].includes(row.status)&&(viewerIsPlayer||manager))items.push({id:`request-${row.id}-${row.status}`,type:'request',title:viewerIsPlayer?`Request ${row.status}`:`Player request ${row.status}`,text:viewerIsPlayer?`Your request for ${row.matchTitle} was ${row.status}.`:`${row.playerName}’s request for ${row.matchTitle} was ${row.status}.`,createdAt:row.updatedAt,matchId:row.matchId,read:false});
 }
 const events=db.prepare(`SELECT e.id,e.type,e.minute,e.description,e.created_at AS createdAt,m.id AS matchId,m.title AS matchTitle,c.visibility,c.id AS communityId,m.organizer_id AS organizerId
  FROM match_events e JOIN matches m ON m.id=e.match_id JOIN communities c ON c.id=m.community_id
  WHERE (m.organizer_id=? OR EXISTS(SELECT 1 FROM match_join_requests r WHERE r.match_id=m.id AND r.user_id=? AND r.status='accepted'))
  ORDER BY e.created_at DESC LIMIT 100`).all(userId,userId);
 for(const row of events){
  if(row.visibility==='private'&&row.organizerId!==userId&&!db.prepare('SELECT 1 FROM community_memberships WHERE community_id=? AND user_id=?').get(row.communityId,userId))continue;
  const titles={live:'Match started',completed:'Match completed',cancelled:'Match cancelled',goal:'Goal recorded','half-time':'Half-time','extra-time':'Extra time started',penalties:'Penalty shootout started'};
  if(!titles[row.type])continue;
  items.push({id:`match-${row.id}`,type:row.type,title:titles[row.type],text:`${row.matchTitle}${row.description&&row.type==='goal'?` · ${row.description}`:''}`,createdAt:row.createdAt,matchId:row.matchId,minute:row.minute,read:false});
 }
 items.sort((a,b)=>new Date((b.createdAt||'').replace(' ','T')+'Z')-new Date((a.createdAt||'').replace(' ','T')+'Z'));
 res.json({activity:items.slice(0,30)});
});

export default router;
