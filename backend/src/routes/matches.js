import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db.js';
import { optionalAuth, requireAuth } from '../middleware.js';

const router = Router();
router.use(optionalAuth);

const membership = db.prepare('SELECT role FROM community_memberships WHERE community_id=? AND user_id=?');
const matchSelect = `SELECT m.*, c.name AS community_name,c.slug AS community_slug,c.location AS community_location,c.visibility AS community_visibility,
 u.name AS organizer_name,u.location AS organizer_location,u.position AS organizer_position,u.skill AS organizer_skill
 FROM matches m JOIN communities c ON c.id=m.community_id JOIN users u ON u.id=m.organizer_id`;
const countAccepted = db.prepare("SELECT COUNT(*) AS count FROM match_join_requests WHERE match_id=? AND status='accepted'");

function canSee(row,userId){return row.community_visibility==='public'||Boolean(userId&&membership.get(row.community_id,userId));}
function canManage(row,userId){return Boolean(userId&&(row.organizer_id===userId||['owner','admin'].includes(membership.get(row.community_id,userId)?.role)));}
function shape(row,userId){
 const own=userId?db.prepare('SELECT id,status,created_at AS createdAt,updated_at AS updatedAt FROM match_join_requests WHERE match_id=? AND user_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1').get(row.id,userId):null;
 const accepted=countAccepted.get(row.id).count;
 const events=db.prepare('SELECT id,type,minute,second,elapsed_seconds AS elapsedSeconds,phase,team,player_id AS playerId,assist_id AS assistId,related_player_id AS relatedPlayerId,description,created_at AS createdAt FROM match_events WHERE match_id=? ORDER BY elapsed_seconds,created_at').all(row.id);
 const attempts=db.prepare('SELECT a.id,a.team,a.attempt,a.scored,a.minute,a.second,a.elapsed_seconds AS elapsedSeconds,a.player_id AS playerId,u.name AS playerName,a.created_at AS createdAt FROM match_shootout_attempts a LEFT JOIN users u ON u.id=a.player_id WHERE a.match_id=? ORDER BY a.attempt,a.team').all(row.id);
 const players=db.prepare("SELECT u.id,u.name,u.position,r.team FROM match_join_requests r JOIN users u ON u.id=r.user_id WHERE r.match_id=? AND r.status='accepted' ORDER BY u.name COLLATE NOCASE").all(row.id);
 const score={A:0,B:0};for(const event of events)if(['A','B'].includes(event.team)){if(['goal','penalty scored'].includes(event.type)&&event.phase!=='penalties')score[event.team]++;if(event.type==='own goal')score[event.team==='A'?'B':'A']++}
 const status=row.lifecycle||row.status;
 const penaltyScore={A:attempts.filter(a=>a.team==='A'&&a.scored).length,B:attempts.filter(a=>a.team==='B'&&a.scored).length};
 const outcome=status!=='completed'?null:attempts.length&&penaltyScore.A!==penaltyScore.B?`Team ${penaltyScore.A>penaltyScore.B?'A':'B'} won on penalties (${penaltyScore.A}–${penaltyScore.B})`:score.A===score.B?attempts.length?`Draw after penalties · ${score.A}–${score.B} (${penaltyScore.A}–${penaltyScore.B} pens)`:`Draw · ${score.A}–${score.B}`:`Team ${score.A>score.B?'A':'B'} won by ${Math.abs(score.A-score.B)} goal${Math.abs(score.A-score.B)===1?'':'s'}`;
 return {id:row.id,communityId:row.community_id,communityName:row.community_name,communitySlug:row.community_slug,communityLocation:row.community_location,title:row.title,date:row.date,time:row.time,kickoffAt:row.kickoff_at,format:row.format,skill:row.skill,maxPlayers:row.max_players,fee:row.fee_inr,description:row.description,status,organizer:{id:row.organizer_id,name:row.organizer_name,location:row.organizer_location,position:row.organizer_position,skill:row.organizer_skill},confirmedCount:accepted,spots:Math.max(0,row.max_players-accepted),players,myRequest:own||null,canManage:canManage(row,userId),lateJoining:Boolean(row.late_joining),extraTimeEnabled:Boolean(row.extra_time_enabled),penaltiesEnabled:Boolean(row.penalties_enabled),startedAt:row.started_at,clockStartedAt:row.clock_started_at,pausedAt:row.paused_at,elapsedSeconds:row.elapsed_seconds||0,completedAt:row.completed_at,score,outcome,events,shootoutAttempts:attempts,joiningOpen:joiningOpen(row)};
}
function timestampMs(value){if(!value)return NaN;const text=String(value);if(/[zZ]|[+-]\d{2}:\d{2}$/.test(text))return Date.parse(text);return Date.parse(text.includes('T')?`${text}Z`:`${text.replace(' ','T')}Z`)}
function kickoffMs(row,useActual=false){const value=useActual&&row.started_at?row.started_at:row.kickoff_at||`${row.date}T${row.time}:00+05:30`;const n=timestampMs(value);return Number.isFinite(n)?n:0}
function elapsedClockSeconds(row,now=Date.now()){const started=timestampMs(row.clock_started_at);return Math.max(0,Number(row.elapsed_seconds)||0)+(Number.isFinite(started)?Math.max(0,Math.floor((now-started)/1000)):0)}
function joiningOpen(row){return (row.lifecycle||row.status)==='upcoming'&&Date.now()<kickoffMs(row)&&countAccepted.get(row.id).count<row.max_players}
function findMatch(id){return db.prepare(`${matchSelect} WHERE m.id=?`).get(id);}
const createSchema=z.object({communityId:z.string().min(1),title:z.string().trim().min(2).max(120),date:z.iso.date(),time:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),format:z.string().trim().min(2).max(40),skill:z.string().trim().min(2).max(50),maxPlayers:z.number().int().min(2).max(100),fee:z.number().int().min(0).max(100000).default(0),description:z.string().trim().max(1200).default(''),lateJoining:z.boolean().default(false),extraTimeEnabled:z.boolean().default(false),penaltiesEnabled:z.boolean().default(false),durationMinutes:z.number().int().min(10).max(180).default(60)});

router.get('/my-matches',requireAuth,(req,res)=>{
 const rows=db.prepare(`${matchSelect} JOIN match_join_requests r ON r.id=(SELECT r2.id FROM match_join_requests r2 WHERE r2.match_id=m.id AND r2.user_id=? ORDER BY r2.created_at DESC,r2.rowid DESC LIMIT 1) WHERE r.user_id=? AND r.status<>'cancelled' AND (c.visibility='public' OR EXISTS(SELECT 1 FROM community_memberships cm WHERE cm.community_id=c.id AND cm.user_id=?)) ORDER BY r.updated_at DESC`).all(req.user.id,req.user.id,req.user.id);
 res.json({matches:rows.map(row=>shape(row,req.user.id))});
});

router.get('/my-history',requireAuth,(req,res)=>{
 const limit=Math.min(50,Math.max(1,Number(req.query.limit)||10)),offset=Math.max(0,Number(req.query.offset)||0);
 const rows=db.prepare(`${matchSelect} JOIN match_join_requests r ON r.match_id=m.id AND r.user_id=? AND r.status='accepted' WHERE m.lifecycle='completed' ORDER BY m.completed_at DESC LIMIT ? OFFSET ?`).all(req.user.id,limit,offset);
 const total=db.prepare("SELECT COUNT(*) AS count FROM matches m JOIN match_join_requests r ON r.match_id=m.id AND r.user_id=? AND r.status='accepted' WHERE m.lifecycle='completed'").get(req.user.id).count;
 res.json({matches:rows.map(row=>shape(row,req.user.id)),limit,offset,total});
});

router.get('/my-stats',requireAuth,(req,res)=>{
 const rows=db.prepare(`SELECT m.id,r.team,
  COALESCE(SUM(CASE WHEN (e.type IN ('goal','penalty scored') AND e.team='A') OR (e.type='own goal' AND e.team='B') THEN 1 ELSE 0 END),0) AS scoreA,
  COALESCE(SUM(CASE WHEN (e.type IN ('goal','penalty scored') AND e.team='B') OR (e.type='own goal' AND e.team='A') THEN 1 ELSE 0 END),0) AS scoreB,
  COALESCE(SUM(CASE WHEN e.type IN ('goal','penalty scored') AND e.player_id=? THEN 1 ELSE 0 END),0) AS goals,
  COALESCE(SUM(CASE WHEN e.type='goal' AND e.assist_id=? THEN 1 ELSE 0 END),0) AS assists,
  COALESCE((SELECT SUM(a.scored) FROM match_shootout_attempts a WHERE a.match_id=m.id AND a.team='A'),0) AS penaltiesA,
  COALESCE((SELECT SUM(a.scored) FROM match_shootout_attempts a WHERE a.match_id=m.id AND a.team='B'),0) AS penaltiesB
  FROM matches m JOIN match_join_requests r ON r.match_id=m.id AND r.user_id=? AND r.status='accepted'
  LEFT JOIN match_events e ON e.match_id=m.id
  WHERE m.lifecycle='completed' GROUP BY m.id,r.team`).all(req.user.id,req.user.id,req.user.id);
 const stats={matches:rows.length,goals:0,assists:0,wins:0,losses:0,draws:0};
 for(const row of rows){stats.goals+=row.goals;stats.assists+=row.assists;if(!['A','B'].includes(row.team))continue;const playerScore=row.team==='A'?row.scoreA:row.scoreB,opponentScore=row.team==='A'?row.scoreB:row.scoreA,playerPens=row.team==='A'?row.penaltiesA:row.penaltiesB,opponentPens=row.team==='A'?row.penaltiesB:row.penaltiesA;if(playerScore>opponentScore||(playerScore===opponentScore&&playerPens>opponentPens))stats.wins++;else if(playerScore<opponentScore||(playerScore===opponentScore&&playerPens<opponentPens))stats.losses++;else stats.draws++}
 res.json({stats});
});

router.get('/leaderboard',(req,res)=>{
 const communityId=String(req.query.community||'all'),period=String(req.query.period||'season');
 const clauses=["m.lifecycle='completed'","(c.visibility='public' OR EXISTS(SELECT 1 FROM community_memberships cm WHERE cm.community_id=c.id AND cm.user_id=?))"],params=[req.user?.id||''];
 if(communityId!=='all'){clauses.push('c.id=?');params.push(communityId)}
 if(period==='season'){clauses.push('m.date>=?');params.push(`${new Date().getFullYear()}-01-01`)}
 const matches=db.prepare(`SELECT m.id,m.community_id AS communityId,c.name AS communityName FROM matches m JOIN communities c ON c.id=m.community_id WHERE ${clauses.join(' AND ')} ORDER BY m.date DESC,m.time DESC`).all(...params),playersById=new Map();
 for(const match of matches){
  const roster=db.prepare("SELECT u.id,u.name,r.team FROM match_join_requests r JOIN users u ON u.id=r.user_id WHERE r.match_id=? AND r.status='accepted'").all(match.id),events=db.prepare("SELECT type,team,player_id AS playerId,assist_id AS assistId FROM match_events WHERE match_id=? AND type IN ('goal','own goal','penalty scored')").all(match.id),attempts=db.prepare('SELECT team,SUM(scored) AS scored FROM match_shootout_attempts WHERE match_id=? GROUP BY team').all(match.id),score={A:0,B:0};
  for(const event of events){if(['goal','penalty scored'].includes(event.type))score[event.team]++;else if(event.type==='own goal')score[event.team==='A'?'B':'A']++}
  const penalties={A:attempts.find(a=>a.team==='A')?.scored||0,B:attempts.find(a=>a.team==='B')?.scored||0};
  for(const player of roster){let row=playersById.get(player.id);if(!row){row={id:player.id,name:player.name,goals:0,assists:0,matches:0,wins:0,communities:new Set()};playersById.set(player.id,row)}row.matches++;row.communities.add(match.communityName);
   for(const event of events){if(['goal','penalty scored'].includes(event.type)&&event.playerId===player.id)row.goals++;if(event.type==='goal'&&event.assistId===player.id)row.assists++}
   if(['A','B'].includes(player.team)){const own=player.team==='A'?score.A:score.B,opponent=player.team==='A'?score.B:score.A,ownPens=player.team==='A'?penalties.A:penalties.B,opponentPens=player.team==='A'?penalties.B:penalties.A;if(own>opponent||(own===opponent&&ownPens>opponentPens))row.wins++}
  }
 }
 const rows=[...playersById.values()].map(row=>({...row,community:[...row.communities].join(', ')}));
 res.json({rows});
});

router.get('/',(req,res)=>{
 const rows=db.prepare(`${matchSelect} WHERE c.visibility='public' OR EXISTS(SELECT 1 FROM community_memberships cm WHERE cm.community_id=c.id AND cm.user_id=?) ORDER BY m.date,m.time`).all(req.user?.id||'');
 res.json({matches:rows.map(row=>shape(row,req.user?.id))});
});

router.post('/',requireAuth,(req,res,next)=>{
 try{
  const data=createSchema.parse(req.body),community=db.prepare('SELECT id,visibility FROM communities WHERE id=?').get(data.communityId);
  if(!community)return res.status(404).json({error:'Community not found.'});
  if(!['owner','admin'].includes(membership.get(community.id,req.user.id)?.role))return res.status(403).json({error:'Only this community’s owner or admin can organise a match.'});
  const kickoff=`${data.date}T${data.time}:00+05:30`,requested=Date.parse(kickoff),id=randomUUID();
  if(requested<=Date.now())return res.status(400).json({error:'Choose a future date and time for this match.'});
  const create=db.transaction(()=>{
   const active=db.prepare("SELECT * FROM matches WHERE community_id=? AND lifecycle IN ('upcoming','live','paused','half-time','extra-time','penalties') ORDER BY kickoff_at").all(community.id);
   const conflict=active.find(row=>{
    const existing=kickoffMs(row,Boolean(row.started_at));
    const minimumGap=120*60*1000;
    return Math.abs(requested-existing)<minimumGap;
   });
   if(conflict)return conflict;
   db.prepare('INSERT INTO matches(id,community_id,organizer_id,title,date,time,venue,format,skill,max_players,fee_inr,description,kickoff_at,late_joining,extra_time_enabled,penalties_enabled,duration_minutes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,community.id,req.user.id,data.title,data.date,data.time,'',data.format,data.skill,data.maxPlayers,data.fee,data.description,kickoff,Number(data.lateJoining),Number(data.extraTimeEnabled),Number(data.penaltiesEnabled),data.durationMinutes);
   return null;
  }).immediate();
  if(create)return res.status(409).json({error:`This community already has a match within two hours. Schedule this match at least two hours before or after “${create.title}” (${create.date} at ${create.time}).`,activeMatch:{id:create.id,title:create.title,date:create.date,time:create.time,status:create.lifecycle||create.status}});
  res.status(201).json({match:shape(findMatch(id),req.user.id)});
 }catch(error){next(error)}
});

router.get('/:id/join-requests',requireAuth,(req,res)=>{
 const match=findMatch(req.params.id);if(!match)return res.status(404).json({error:'Match not found.'});
 if(!canManage(match,req.user.id))return res.status(403).json({error:'Only this match’s organiser or community managers can view player requests.'});
 const rows=db.prepare(`SELECT r.id,r.status,r.team,r.created_at AS createdAt,r.updated_at AS updatedAt,u.id AS userId,u.name,u.location,u.position,u.skill FROM match_join_requests r JOIN users u ON u.id=r.user_id WHERE r.match_id=? ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'accepted' THEN 1 WHEN 'rejected' THEN 2 ELSE 3 END,r.created_at`).all(match.id);
 res.json({requests:rows,match:shape(match,req.user.id)});
});

router.patch('/:id/join-requests/:requestId',requireAuth,(req,res,next)=>{
 try{
  const data=z.object({status:z.enum(['accepted','rejected'])}).parse(req.body),match=findMatch(req.params.id);
  if(!match)return res.status(404).json({error:'Match not found.'});
  if(!canManage(match,req.user.id))return res.status(403).json({error:'Only this match’s organiser or community managers can review player requests.'});
  const request=db.prepare('SELECT * FROM match_join_requests WHERE id=? AND match_id=?').get(req.params.requestId,match.id);
  if(!request)return res.status(404).json({error:'Player request not found.'});
  if(request.user_id===match.organizer_id)return res.status(409).json({error:'The match organiser cannot approve their own player request.'});
  if(request.user_id===req.user.id)return res.status(403).json({error:'You cannot review your own player request.'});
  if(request.status!=='pending')return res.status(409).json({error:'Only pending requests can be reviewed.'});
  if(data.status==='accepted'&&['completed','cancelled'].includes(match.lifecycle||match.status))return res.status(409).json({error:'Players cannot be accepted into a completed or cancelled match.'});
  const review=db.transaction(()=>{
   if(data.status==='accepted'){
    const confirmed=countAccepted.get(match.id).count;
    if(confirmed>=match.max_players)return false;
   }
   db.prepare("UPDATE match_join_requests SET status=?,updated_at=datetime('now') WHERE id=? AND status='pending'").run(data.status,request.id);
   return true;
  }).immediate();
  if(!review)return res.status(409).json({error:'This match is full. No additional player can be accepted.'});
  const saved=db.prepare(`SELECT r.id,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,u.id AS userId,u.name,u.location,u.position,u.skill FROM match_join_requests r JOIN users u ON u.id=r.user_id WHERE r.id=?`).get(request.id);
  res.json({request:saved,match:shape(findMatch(match.id),req.user.id)});
 }catch(error){next(error)}
});

router.post('/:id/join-requests',requireAuth,(req,res)=>{
 const match=findMatch(req.params.id);if(!match)return res.status(404).json({error:'Match not found.'});
 if(!canSee(match,req.user.id))return res.status(404).json({error:'Match not found.'});
 if(!joiningOpen(match))return res.status(409).json({error:(match.lifecycle||match.status)!=='upcoming'?'Match in Progress — Joining Closed':'Match requests close at kickoff.'});
 if(!membership.get(match.community_id,req.user.id))return res.status(403).json({error:'Join the community before requesting a match spot.'});
 const previous=db.prepare("SELECT id,status FROM match_join_requests WHERE match_id=? AND user_id=? AND status IN ('pending','accepted')").get(match.id,req.user.id);
 if(previous)return res.status(409).json({error:previous.status==='pending'?'You already have a pending request for this match.':'You already have a confirmed place in this match.',status:previous.status});
 if(countAccepted.get(match.id).count>=match.max_players)return res.status(409).json({error:'This match is full.'});
 const manager=canManage(match,req.user.id),id=randomUUID();db.prepare("INSERT INTO match_join_requests(id,match_id,user_id,status) VALUES(?,?,?,?)").run(id,match.id,req.user.id,manager?'accepted':'pending');
 res.status(201).json({request:db.prepare('SELECT id,status,created_at AS createdAt,updated_at AS updatedAt FROM match_join_requests WHERE id=?').get(id),match:shape(findMatch(match.id),req.user.id)});
});

router.patch('/:id/teams',requireAuth,(req,res)=>{
 const match=findMatch(req.params.id);if(!match)return res.status(404).json({error:'Match not found.'});
 if(!canManage(match,req.user.id))return res.status(403).json({error:'Only the organiser or community admins can manage teams.'});
 if((match.lifecycle||match.status)!=='upcoming')return res.status(409).json({error:'Teams are locked after the match starts.'});
 const parsed=z.object({userId:z.string().min(1),team:z.enum(['A','B']).nullable()}).safeParse(req.body);
 if(!parsed.success)return res.status(400).json({error:'Choose Team A, Team B, or unassigned.'});
 const member=db.prepare("SELECT id FROM match_join_requests WHERE match_id=? AND user_id=? AND status='accepted'").get(match.id,parsed.data.userId);
 if(!member)return res.status(404).json({error:'Only accepted match players can be assigned to teams.'});
 db.prepare("UPDATE match_join_requests SET team=?,updated_at=datetime('now') WHERE match_id=? AND user_id=? AND status='accepted'").run(parsed.data.team,match.id,parsed.data.userId);
 res.json({match:shape(findMatch(match.id),req.user.id)});
});

router.patch('/:id/lifecycle',requireAuth,(req,res)=>{
 const match=findMatch(req.params.id);if(!match)return res.status(404).json({error:'Match not found.'});if(!canManage(match,req.user.id))return res.status(403).json({error:'Only the organiser or community admins can change match status.'});
 const parsed=z.object({status:z.enum(['live','paused','half-time','extra-time','penalties','completed','cancelled'])}).safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Choose a valid match status.'});
 const current=match.lifecycle||match.status,next=parsed.data.status,allowed={upcoming:['live','cancelled'],live:['paused','half-time','completed'],'paused':['live','completed'],'half-time':['live','extra-time','penalties','completed'],'extra-time':['half-time','penalties','completed','paused'],penalties:['completed'],completed:[],cancelled:[]};
 if(!allowed[current]?.includes(next))return res.status(409).json({error:`Cannot move a ${current} match to ${next}.`});
 const now=Date.now();if(next==='live'&&current==='upcoming'&&now<kickoffMs(match))return res.status(409).json({error:'A future match cannot be started before its scheduled kickoff.'});
 if(next==='live'&&current==='upcoming'){
  const roster=db.prepare("SELECT team,COUNT(*) AS count FROM match_join_requests WHERE match_id=? AND status='accepted' GROUP BY team").all(match.id);
  const assigned=new Map(roster.map(row=>[row.team,row.count]));
  const total=roster.reduce((sum,row)=>sum+row.count,0);
  const assignedTotal=(assigned.get('A')||0)+(assigned.get('B')||0);
  if(total<2||(assigned.get('A')||0)<1||(assigned.get('B')||0)<1||assignedTotal!==total)return res.status(409).json({error:'Accept at least two players, assign every confirmed player to Team A or Team B, and include players on both teams before starting.'});
 }
 if(next==='extra-time'&&!match.extra_time_enabled)return res.status(409).json({error:'Extra time is not enabled for this match.'});
 if(next==='penalties'&&!match.penalties_enabled)return res.status(409).json({error:'Penalty shootouts are not enabled for this match.'});
 if(next==='penalties'){const currentScore=shape(match,req.user.id).score;if(currentScore.A!==currentScore.B)return res.status(409).json({error:'A shootout is only available when the match is tied.'})}
 const nowText=new Date(now).toISOString().slice(0,19).replace('T',' ');
 let elapsed=Number(match.elapsed_seconds)||0,startedAt=match.started_at,clockStartedAt=match.clock_started_at,pausedAt=match.paused_at,completedAt=match.completed_at;
 if(['paused','half-time','penalties','completed','cancelled'].includes(next)){
  elapsed=elapsedClockSeconds(match,now);clockStartedAt=null;pausedAt=['completed','cancelled'].includes(next)?null:nowText;
 }
 if(next==='live'){
  if(current==='upcoming'){startedAt=nowText;elapsed=0}
  clockStartedAt=nowText;pausedAt=null;
 }
 if(next==='extra-time'){clockStartedAt=nowText;pausedAt=null}
 if(next==='completed'||next==='cancelled')completedAt=nowText;
 db.prepare("UPDATE matches SET lifecycle=?,status=CASE WHEN ? IN ('completed','cancelled') THEN ? ELSE status END,started_at=?,clock_started_at=?,paused_at=?,elapsed_seconds=?,completed_at=? WHERE id=?").run(next,next,next,startedAt,clockStartedAt,pausedAt,elapsed,completedAt,match.id);
 db.prepare('INSERT INTO match_events(id,match_id,type,minute,second,elapsed_seconds,phase,description) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),match.id,next,Math.floor(elapsed/60),elapsed%60,elapsed,next,`Match ${next}`);
 res.json({match:shape(findMatch(match.id),req.user.id)});
});

router.post('/:id/events',requireAuth,(req,res)=>{
 const match=findMatch(req.params.id);if(!match)return res.status(404).json({error:'Match not found.'});if(!canManage(match,req.user.id))return res.status(403).json({error:'Only the organiser or community admins can record match events.'});
 const parsed=z.object({type:z.enum(['goal','own goal','penalty scored','penalty missed','yellow card','red card','substitution','foul','handball','offside','corner','free kick','shot on target','shot off target','save','var review','injury']),team:z.enum(['A','B']),playerId:z.string().min(1),assistId:z.string().optional().nullable(),relatedPlayerId:z.string().optional().nullable(),phase:z.enum(['regulation','extra-time']).default('regulation')}).safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Check the event details and try again.'});
 const status=match.lifecycle||match.status;if(!['live','extra-time'].includes(status))return res.status(409).json({error:'Match events can only be recorded while the match clock is running.'});const data=parsed.data;if(data.phase==='extra-time'&&status!=='extra-time')return res.status(409).json({error:'Extra-time events require the match to be in extra time.'});
 const eligible=db.prepare("SELECT user_id,team FROM match_join_requests WHERE match_id=? AND status='accepted'");const players=new Map(eligible.all(match.id).map(r=>[r.user_id,r.team]));if(!players.has(data.playerId))return res.status(400).json({error:'Select a confirmed match participant.'});if(players.get(data.playerId)!==data.team)return res.status(400).json({error:'The selected player does not belong to that team.'});if(data.assistId&&data.assistId===data.playerId)return res.status(400).json({error:'The scorer cannot assist their own goal.'});if(data.assistId&&!players.has(data.assistId))return res.status(400).json({error:'Select a confirmed participant for the assist.'});if(data.assistId&&players.get(data.assistId)!==data.team)return res.status(400).json({error:'The assist must come from the scorer’s team.'});if(data.relatedPlayerId&&(!players.has(data.relatedPlayerId)||players.get(data.relatedPlayerId)!==data.team))return res.status(400).json({error:'Choose another confirmed player from the same team.'});
 const id=randomUUID(),elapsed=Math.floor(elapsedClockSeconds(match)),minute=Math.floor(elapsed/60),second=elapsed%60,player=db.prepare('SELECT name FROM users WHERE id=?').get(data.playerId)?.name,assist=data.assistId?db.prepare('SELECT name FROM users WHERE id=?').get(data.assistId)?.name:'',related=data.relatedPlayerId?db.prepare('SELECT name FROM users WHERE id=?').get(data.relatedPlayerId)?.name:'';const description=data.type==='goal'?`${player} scores${assist?`, assisted by ${assist}`:''}`:data.type==='own goal'?`${player} scores an own goal for Team ${data.team==='A'?'B':'A'}`:data.type==='substitution'?`${related||'Player'} on for ${player}`:data.type==='penalty scored'?`${player} scores a penalty`:data.type==='penalty missed'?`${player} misses a penalty`:data.type==='var review'?`VAR review · ${player}`:data.type==='injury'?`Injury stoppage · ${player}`:data.type==='save'?`Save by ${player}`:`${player} · ${data.type}`;
 db.prepare('INSERT INTO match_events(id,match_id,type,minute,second,elapsed_seconds,phase,team,player_id,assist_id,related_player_id,description) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(id,match.id,data.type,minute,second,elapsed,data.phase,data.team,data.playerId,data.assistId||null,data.relatedPlayerId||null,description);
 res.status(201).json({match:shape(findMatch(match.id),req.user.id)});
});

router.post('/:id/shootout',requireAuth,(req,res)=>{
 const match=findMatch(req.params.id);if(!match)return res.status(404).json({error:'Match not found.'});if(!canManage(match,req.user.id))return res.status(403).json({error:'Only the organiser or community admins can record attempts.'});if((match.lifecycle||match.status)!=='penalties')return res.status(409).json({error:'The match is not in a penalty shootout.'});
 const parsed=z.object({team:z.enum(['A','B']),scored:z.boolean(),playerId:z.string().min(1)}).safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Choose a team, penalty taker, and result.'});const player=db.prepare("SELECT team FROM match_join_requests WHERE match_id=? AND user_id=? AND status='accepted'").get(match.id,parsed.data.playerId);if(!player||player.team!==parsed.data.team)return res.status(400).json({error:'The penalty taker must be a confirmed player on the selected team.'});const attempt=(db.prepare('SELECT COALESCE(MAX(attempt),0)+1 AS n FROM match_shootout_attempts WHERE match_id=? AND team=?').get(match.id,parsed.data.team)).n,elapsed=Math.floor(elapsedClockSeconds(match));
 db.prepare('INSERT INTO match_shootout_attempts(id,match_id,team,attempt,scored,player_id,minute,second,elapsed_seconds) VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(),match.id,parsed.data.team,attempt,Number(parsed.data.scored),parsed.data.playerId,Math.floor(elapsed/60),elapsed%60,elapsed);res.status(201).json({match:shape(findMatch(match.id),req.user.id)});
});

router.delete('/:id/join-requests/:requestId',requireAuth,(req,res)=>{
 const request=db.prepare('SELECT * FROM match_join_requests WHERE id=? AND match_id=?').get(req.params.requestId,req.params.id);
 if(!request)return res.status(404).json({error:'Player request not found.'});
 if(request.user_id!==req.user.id)return res.status(403).json({error:'You can only cancel your own request.'});
 if(request.status!=='pending')return res.status(409).json({error:'Only pending requests can be cancelled.'});
 db.prepare("UPDATE match_join_requests SET status='cancelled',updated_at=datetime('now') WHERE id=?").run(request.id);
 res.json({request:{id:request.id,status:'cancelled'}});
});

router.delete('/:id',requireAuth,(req,res)=>{
 const match=findMatch(req.params.id);if(!match)return res.status(404).json({error:'Match not found.'});
 if(!canManage(match,req.user.id))return res.status(403).json({error:'Only the match organiser or a community admin can delete this match.'});
 db.prepare('DELETE FROM matches WHERE id=?').run(match.id);
 res.json({message:'Match deleted.'});
});

router.get('/:id',(req,res)=>{
 const match=findMatch(req.params.id);if(!match||!canSee(match,req.user?.id))return res.status(404).json({error:'Match not found.'});
 res.json({match:shape(match,req.user?.id)});
});

export default router;
