const API_BASE = import.meta.env.VITE_API_URL || '/api';
export function getToken(){return localStorage.getItem('fs-token')||''}
export function notifySessionChange(){
 try{const channel=new BroadcastChannel('footscape-session');channel.postMessage({type:'session-changed'});channel.close()}catch{}
 window.dispatchEvent(new Event('footscape-session-changed'));
}
export async function api(path,{method='GET',body,auth=true}={}){
 const token=getToken();
 const response=await fetch(`${API_BASE}${path}`,{method,headers:{'Content-Type':'application/json',...(auth&&token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const text=await response.text();
 let payload={};
 if(text){
  try{payload=JSON.parse(text)}
  catch{
   const contentType=response.headers.get('content-type')||'unknown content type';
   const error=new Error(`The API returned a non-JSON response (${response.status}, ${contentType}). Check the API URL and /api proxy.`);
   error.status=response.status;
   throw error;
  }
 }
 if(response.status===401&&auth&&token){localStorage.removeItem('fs-token');localStorage.removeItem('fs-user');notifySessionChange()}
 if(!response.ok){const error=new Error(payload.error||`Request failed (${response.status}).`);error.status=response.status;error.details=payload.details;error.activeMatch=payload.activeMatch;throw error}
 return payload;
}
