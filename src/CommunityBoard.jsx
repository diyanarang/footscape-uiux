import {useEffect,useState} from 'react';
import {Send,Trash2} from 'lucide-react';
import {api} from './api.js';

export default function CommunityBoard({community}){
 const [posts,setPosts]=useState([]),[body,setBody]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const canManage=['owner','admin'].includes(community.membershipRole);
 useEffect(()=>{let active=true;api('/communities/'+community.id+'/board').then(r=>{if(active)setPosts(r.posts||[])}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[community.id]);
 const publish=async event=>{event.preventDefault();if(!body.trim())return;setBusy(true);setError('');try{const r=await api('/communities/'+community.id+'/board',{method:'POST',body:{body}});setPosts(v=>[r.post,...v]);setBody('')}catch(e){setError(e.message)}finally{setBusy(false)}};
 const remove=async id=>{try{await api('/communities/'+community.id+'/board/'+id,{method:'DELETE'});setPosts(v=>v.filter(post=>post.id!==id))}catch(e){setError(e.message)}};
 return <section className="community-board"><div className="gallery-heading"><div><h2>Community board</h2><p>Updates and notes from your community admins.</p></div></div>{canManage&&<form className="board-compose" onSubmit={publish}><label className="sr-only" htmlFor="community-board-message">Write a community update</label><textarea id="community-board-message" value={body} onChange={e=>setBody(e.target.value)} maxLength={1000} placeholder="Share an update with the community…" required/><div><small>{body.length}/1000</small><button className="button button-dark button-small" disabled={busy||!body.trim()}>{busy?'Posting…':'Post update'} <Send size={14}/></button></div></form>}{error&&<p className="form-error">{error}</p>}{posts.length?<div className="board-posts">{posts.map(post=><article className="feed-note board-post" key={post.id}><span className="feed-avatar">{post.authorName?.[0]||'A'}</span><div><b>{post.authorName} · Community admin</b><p>{post.body}</p><small>{new Date(post.createdAt.replace(' ','T')+'Z').toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</small></div>{canManage&&<button className="gallery-remove" onClick={()=>remove(post.id)} aria-label="Delete board post"><Trash2 size={14}/></button>}</article>)}</div>:<div className="gallery-empty"><span>✳</span><p>No updates posted yet.</p></div>}</section>
}
