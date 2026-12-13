import assert from 'node:assert/strict';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8787');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname), 'Run against a local test database.');
const page = await fetch(base);
assert.match(await page.text(), /content="cloudflare-stage"/);
async function call(path, {method='GET', body, cookie, expected=200, origin=base.origin}={}) {
  const headers = {Origin:origin};
  if (cookie) headers.Cookie = cookie;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(new URL('/api'+path, base), {method, headers, body:JSON.stringify(body)});
  const value = await response.json();
  assert.equal(response.status, expected, method+' '+path+' '+JSON.stringify(value));
  return {value, cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
assert.equal((await call('/health')).value.storage, 'd1');
const tag = Date.now().toString(36);
const password = 'stage-only-'+crypto.randomUUID();
const register = suffix => call('/auth/register', {method:'POST', body:{username:'test'+tag+suffix, password}, expected:201});
const alice = await register('a'), bob = await register('b');
const post = (path, body, expected=200) => call(path,{method:'POST',cookie:alice.cookie,body,expected});
const config = {mode:'custom',custom_questions:['Explain an indexing trade-off.'],max_questions:1};
const {value:session} = await post('/sessions',config,201);
const path = '/sessions/'+session.id;
await call(path, {cookie:bob.cookie,expected:404});
await call(path+'/pause', {method:'POST',cookie:alice.cookie,body:{},origin:'https://outside.example',expected:403});
assert.equal((await post(path+'/pause',{})).value.status,'paused');
const answer = {event_id:crypto.randomUUID(),question_id:session.current_question_id,text:'An index adds write cost and can reduce read time.'};
await post(path+'/answers',answer,409);
await post(path+'/resume',{});
await post(path+'/answers',answer);
await post(path+'/answers',answer);
await post('/auth/logout',{});
await call(path+'/report',{cookie:alice.cookie,expected:401});
const login = await call('/auth/login',{method:'POST',body:{login:'test'+tag+'a', password}});
const report = (await call(path+'/report',{cookie:login.cookie})).value;
assert.equal(report.answered,1);
assert.equal(report.questions[0].answer,answer.text);
assert.equal((await call('/account/export',{cookie:login.cookie})).value.sessions.length,1);
console.log('Cloudflare staging passed account isolation, paused submissions, retry, login and saved-report checks.');

