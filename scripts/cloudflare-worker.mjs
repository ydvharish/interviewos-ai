import {scrypt, randomBytes, createHash, timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {promisify} from 'node:util';
import {prepareSession, applyAnswer, applyEvent, expire, transition, makeReport} from '../web/offline.js';

const derive = promisify(scrypt);
const cookieName = '__Host-interviewos_stage';
const maxAge = 7 * 86400;
const assetRoot = 'https://ydvharish.github.io/interviewos-ai/web';
const digest = value => createHash('sha256').update(value).digest('hex');
const now = () => Math.floor(Date.now()/1000);
const fail = (status,message) => { throw Object.assign(Error(message),{status}); };
const json = (value,status=200,headers={}) => Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const cookie = (value,age) => cookieName+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
const profile = row => ({id:row.id,login:row.login,username:row.login,email:null,name:row.name});
const active = state => state==='active' || state==='paused';

async function readBody(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) fail(415,'Send a JSON request.');
  const reader=request.body?.getReader(), chunks=[];
  let length=0;
  if (!reader) fail(400,'Missing JSON.');
  for (;;) {
    const {done,value}=await reader.read();
    if (done) break;
    length+=value.length;
    if (length>200000) { await reader.cancel(); fail(413,'Request too large.'); }
    chunks.push(value);
  }
  try {
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (data && typeof data==='object' && !Array.isArray(data)) return data;
  } catch {}
  fail(400,'Expected a JSON object.');
}

async function limit(db,label,window,max) {
  const stamp=now(), ttl=stamp+window;
  const row=await db.prepare('INSERT INTO edge_rates VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET used=CASE WHEN expires<=? THEN 1 ELSE used+1 END, expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING used')
    .bind(digest(label),ttl,stamp,stamp).first();
  if(row.used>max) fail(429,'Too many attempts. Try again later.');
}

async function verifier(password,salt) {
  return Buffer.from(await derive(password,salt,64,{N:32768,r:8,p:1,maxmem:67108864}));
}
async function authenticate(db,b,request,register) {
  const login=String((register?b.username:b.login)||'').trim().toLowerCase();
  if (!/^[a-z][a-z0-9_-]{2,31}$/.test(login) || typeof b.password!=='string' ||
      b.password.length>(256) || b.password.length<(register?10:1)) fail(422,'Use a valid username and password.');
  const peer=request.headers.get('CF-Connecting-IP') || 'local';
  await limit(db,'auth-ip:'+peer,900,40);
  await limit(db,'auth-user:'+login,600,12);
  let row;
  if(register) {
    await limit(db,'signup-ip:'+peer,86400,8);
    await limit(db,'signup-total',86400,100);
    const name=String(b.name||login).trim().slice(0,100), salt=randomBytes(16);
    const hash=Buffer.concat([salt,await verifier(b.password,salt)]).toString('base64');
    row={id:crypto.randomUUID(),login,name};
    const inserted=await db.prepare('INSERT INTO edge_users VALUES(?,?,?,?) ON CONFLICT(login) DO NOTHING').bind(row.id,login,name,hash).run();
    if(!inserted.meta.changes) fail(409,'This username is unavailable.');
  } else {
    row=await db.prepare('SELECT * FROM edge_users WHERE login=?').bind(login).first();
    const stored=row?Buffer.from(row.verifier,'base64'):Buffer.alloc(80);
    const actual=await verifier(b.password,stored.subarray(0,16));
    if(!timingSafeEqual(actual,stored.subarray(16)) || !row) fail(401,'Invalid username or password.');
  }
  const token=randomBytes(32).toString('hex');
  await db.batch([
    db.prepare('DELETE FROM edge_tokens WHERE expires<=?').bind(now()),
    db.prepare('DELETE FROM edge_rates WHERE expires<=?').bind(now()),
    db.prepare('INSERT INTO edge_tokens VALUES(?,?,?)').bind(digest(token),row.id,now()+maxAge)
  ]);
  return json({user:profile(row)},register?201:200,{'Set-Cookie':cookie(token,maxAge)});
}
async function handleAPI(request,env,url) {
  const db=env.DB, path=url.pathname.slice(4), method=request.method;
  if(method!=='GET' && (request.headers.get('Origin')!==url.origin || request.headers.get('Sec-Fetch-Site')==='cross-site')) fail(403,'Open the application on its own origin.');
  if(path==='/health' && method==='GET') {
    await db.prepare('SELECT id FROM edge_users LIMIT 1').first();
    return json({status:'ok',storage:'d1',service:'interviewos-ai-stage'});
  }
  if(path==='/auth/options' && method==='GET') return json({google:false,local_registration:true,registration_identifier:'username'});
  if(method==='POST' && ['/auth/register','/auth/login'].includes(path)) return authenticate(db,await readBody(request),request,path==='/auth/register');
  const token=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  const user=token && await db.prepare('SELECT u.id,u.login,u.name FROM edge_users u JOIN edge_tokens t ON u.id=t.owner WHERE t.digest=? AND t.expires>?').bind(digest(token),now()).first();
  if(path==='/auth/me' && method==='GET') return json({user:user?profile(user):null});
  if(!user) fail(401,'Sign in to access your workspace.');
  if(path==='/auth/logout' && method==='POST') {
    await db.prepare('DELETE FROM edge_tokens WHERE digest=?').bind(digest(token)).run();
    return json({ok:true},200,{'Set-Cookie':cookie('',0)});
  }
  if(path==='/resumes' && method==='GET') return json([]);
  if(path==='/account/export' && method==='GET') {
    const {results}=await db.prepare('SELECT body FROM edge_sessions WHERE owner=? ORDER BY created DESC').bind(user.id).all();
    return json({user:profile(user),sessions:results.map(row=>JSON.parse(row.body))},200,{'Content-Disposition':'attachment; filename="interviewos-account.json"'});
  }
  if(path==='/account/password' && method==='PATCH') {
    const b=await readBody(request);
    if(typeof b.current_password!=='string' || b.current_password.length>256 || typeof b.new_password!=='string' || b.new_password.length<10 || b.new_password.length>256) fail(422,'Enter your current password and a new password of 10 to 256 characters.');
    await limit(db,'password:'+user.id,900,10);
    const {verifier:old}=await db.prepare('SELECT verifier FROM edge_users WHERE id=?').bind(user.id).first();
    const stored=Buffer.from(old,'base64');
    if(!timingSafeEqual(await verifier(b.current_password,stored.subarray(0,16)),stored.subarray(16))) fail(403,'Current password is incorrect.');
    const salt=randomBytes(16), next=Buffer.concat([salt,await verifier(b.new_password,salt)]).toString('base64');
    const [updated]=await db.batch([
      db.prepare('UPDATE edge_users SET verifier=? WHERE id=? AND verifier=?').bind(next,user.id,old),
      db.prepare('DELETE FROM edge_tokens WHERE owner=? AND digest<>? AND EXISTS(SELECT 1 FROM edge_users WHERE id=? AND verifier=?)').bind(user.id,digest(token),user.id,next)
    ]);
    if(!updated.meta.changes) fail(409,'Account changed. Try again.');
    return json({ok:true});
  }
  if(path==='/account' && method==='DELETE') {
    await db.prepare('DELETE FROM edge_users WHERE id=?').bind(user.id).run();
    return json({ok:true},200,{'Set-Cookie':cookie('',0)});
  }
  if(path==='/account' && method==='PATCH') {
    const name=String((await readBody(request)).name||'').trim();
    if(!name || name.length>100) fail(422,'Enter a name up to 100 characters.');
    await db.prepare('UPDATE edge_users SET name=? WHERE id=?').bind(name,user.id).run();
    return json({user:profile({...user,name})});
  }
  if(path==='/sessions' && method==='POST') {
    await limit(db,'create:'+user.id,86400,100);
    const config=await readBody(request);
    if(config.provider_mode && config.provider_mode!=='offline') fail(422,'Choose the built-in question engine.');
    const s=prepareSession(config); s.id=crypto.randomUUID(); s.source='account';
    const existing=await db.prepare("SELECT id FROM edge_sessions WHERE owner=? AND status IN ('active','paused')").bind(user.id).first();
    if(existing) await sessionOperation(db,user.id,existing.id,'get',{});
    const result=await db.prepare('INSERT INTO edge_sessions(id,owner,status,created,body) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING').bind(s.id,user.id,s.status,s.created_at,JSON.stringify(s)).run();
    if(!result.meta.changes) fail(409,'Resume or finish the existing interview first.');
    return json(s,201);
  }
  if(path==='/sessions' && method==='GET') {
    const {results}=await db.prepare("SELECT id,status,created AS created_at,json_extract(body,'$.config.title') AS title,json_extract(body,'$.config.difficulty') AS difficulty FROM edge_sessions WHERE owner=? ORDER BY created DESC").bind(user.id).all();
    return json(results.map(r=>({...r,config:{title:r.title,difficulty:r.difficulty}})));
  }
  const match=/^\/sessions\/([\w-]+)(?:\/(answers|events|pause|resume|finish|report))?$/.exec(path);
  if(match) {
    const action=match[2]||'get';
    if(method!==(action==='get'||action==='report'?'GET':'POST')) fail(405,'Unsupported method.');
    return json(await sessionOperation(db,user.id,match[1],action,method==='POST'?await readBody(request):{}));
  }
  fail(404,'This feature is unavailable on the Cloudflare test version.');
}
async function sessionOperation(db,owner,id,action,payload) {
  for(let attempt=0;attempt<4;attempt++) {
    const row=await db.prepare('SELECT revision,body,status FROM edge_sessions WHERE owner=? AND id=?').bind(owner,id).first();
    if(!row) fail(404,'Interview not found.');
    const s=JSON.parse(row.body), stamp=now();
    expire(s,stamp);
    if(action==='answers') applyAnswer(s,payload,stamp);
    else if(action==='events') applyEvent(s,payload,stamp);
    else if(['finish','pause','resume'].includes(action)) transition(s,action,stamp);
    if(action==='report' && active(s.status)) fail(409,'Complete the interview to view its report.');
    const body=JSON.stringify(s);
    if(body!==row.body) {
      if(Buffer.byteLength(body)>1850000) fail(413,'Interview storage limit reached.');
      const updated=await db.prepare('UPDATE edge_sessions SET body=?,status=?,revision=revision+1 WHERE owner=? AND id=? AND revision=?').bind(body,s.status,owner,id,row.revision).run();
      if(!updated.meta.changes) continue;
    }
    return action==='report'?makeReport(s):s;
  }
  fail(409,'Interview changed concurrently. Retry this action.');
}
export default {async fetch(request,env) {
  const url=new URL(request.url);
  try {
    if(url.pathname.startsWith('/api/')) return await handleAPI(request,env,url);
    if(!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});
    let response;
    if(url.pathname.startsWith('/assets/')) {
      if(!/^\/assets\/(?:speech|vision|resume|vad)\/[a-zA-Z0-9_.\/-]+$/.test(url.pathname)) return new Response(null,{status:404});
      response=await fetch(assetRoot+url.pathname,{method:request.method,redirect:'manual'});
      if(response.status>=300 && response.status<400) return new Response('Model source redirected.',{status:502});
    } else response=await env.ASSETS.fetch(request);
    if(response.headers.get('Content-Type')?.includes('text/html') && response.ok) {
      response=new HTMLRewriter().on('head',{element(el){el.append('<meta name="interviewos-mode" content="cloudflare-stage">',{html:true});}}).transform(response);
    }
    const result=new Response(response.body,response);
    result.headers.set('X-Content-Type-Options','nosniff');
    result.headers.set('Referrer-Policy','same-origin');
    result.headers.set('Permissions-Policy','camera=(self), microphone=(self), geolocation=()');
    result.headers.set('Content-Security-Policy',url.pathname==='/assets/speech/vosk-worker.js'?
      "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'self' data:; worker-src 'none'":
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'");
    return result;
  } catch(error) {
    return json({detail:error.status?error.message:'Request could not be completed.'},error.status||500);
  }
}};
