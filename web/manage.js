const $ = id => document.getElementById(id);
const make = tag => document.createElement(tag);
let banks = [], active = null, items = [];

async function api(url, method = 'GET', body) {
  const result = await fetch('./api/' + url, {
    method, headers: body ? {'Content-Type':'application/json'} : {}, body: body && JSON.stringify(body)
  });
  const data = await result.json();
  if (!result.ok) throw Error(result.status === 401 ? 'Sign in from the dashboard to use your question library.' : data.detail || 'Could not complete this request.');
  return data;
}
const run = action => async event => {
  event?.preventDefault();
  try { await action(event); } catch (e) { $('status').textContent = e.message; }
};
function button(label, action) {
  const b = make('button'); b.type = 'button'; b.textContent = label;
  b.className = 'secondary'; b.addEventListener('click', run(action)); return b;
}
function field(parent, item, key, label, multiline, limit) {
  const el = make('label'); el.textContent = label;
  const input = make(multiline ? 'textarea' : 'input');
  input.value = item[key] || ''; input.maxLength = limit; input.required = key === 'text';
  input.oninput = () => { item[key] = input.value; }; el.append(input); parent.append(el);
}
function draw() {
  $('questions').replaceChildren(...items.map((item, i) => {
    const row = make('section'); row.className = 'q';
    field(row, item, 'text', 'Question ' + (i + 1), true, 1500);
    const more = make('details'), title = make('summary'); title.textContent = 'Skill and evaluation criteria'; more.append(title);
    field(more,item,'skill','Skill',false,100); field(more,item,'expected_answer','Expected answer',true,2000);
    field(more,item,'criteria','Evaluation criteria',true,1000); row.append(more);
    const nav = make('div'); nav.className = 'qnav';
    const change = (label, fn, disabled) => { const b = button(label, () => { fn(); draw(); }); b.disabled = disabled; nav.append(b); };
    change('Move up', () => {[items[i-1],items[i]] = [items[i],items[i-1]];}, i === 0);
    change('Move down', () => {[items[i+1],items[i]] = [items[i],items[i+1]];}, i === items.length-1);
    change('Duplicate', () => items.splice(i+1,0,{...item}), items.length >= 100);
    change('Remove', () => items.splice(i,1), items.length <= 1);
    row.append(nav); return row;
  }));
  $('delete').disabled = !active; $('add').disabled = items.length >= 100;
}
function select(bank) {
  active = bank; $('name').value = bank?.name || ''; items = structuredClone(bank?.questions || [{text:''}]); draw();
}
async function refresh() {
  banks = await api('banks'); $('banks').replaceChildren(...banks.map(b => button(b.name, () => select(b))));
  if (!banks.length) $('banks').textContent = 'Your saved banks will appear here.';
}
function readCsv(text) {
  const rows = []; let row = [], value = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i+1] === '"') { value += '"'; i++; } else { quoted = !quoted; }
    } else if (c === ',' && !quoted) { row.push(value); value = ''; }
    else if (c === '\n' && !quoted) { row.push(value.trim()); rows.push(row); row = []; value = ''; }
    else value += c;
  }
  if (quoted) throw Error('CSV contains an unclosed quote.');
  if (value || row.length) { row.push(value.trim()); rows.push(row); }
  const headers = (rows.shift() || []).map(k => k.trim().toLowerCase());
  if (!headers.includes('text')) throw Error('CSV requires a text column. Optional columns are skill, expected_answer and criteria.');
  return rows.filter(r => r.some(v => v.trim())).map(r => Object.fromEntries(headers.map((h,i) => [h,r[i] || ''])));
}
$('new').onclick = () => select(null);
$('add').onclick = () => { items.push({text:''}); draw(); };
$('editor').onsubmit = run(async () => {
  const saved = await api(active ? 'banks/' + active.id : 'banks',active ? 'PATCH':'POST',
    {name:$('name').value,questions:items,updated_at:active?.updated_at});
  await refresh(); select(saved); $('status').textContent = 'Bank saved.';
});
$('import').onchange = run(async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  if (file.size > 500000) throw Error('Choose a file under 500 KB.');
  const text = (await file.text()).replace(/^\uFEFF/,'');
  const data = file.name.toLowerCase().endsWith('.csv') ? readCsv(text) : JSON.parse(text);
  const list = Array.isArray(data) ? data : data.questions;
  if (!Array.isArray(list) || !list.length || list.length > 100) throw Error('Import 1 to 100 questions.');
  const imported = list.map(row => {
    const q = typeof row === 'string' ? {text:row} : row;
    if (!q || typeof q.text !== 'string' || !q.text.trim() || q.text.length > 1500) throw Error('Each row needs a question of 1 to 1500 characters.');
    return Object.fromEntries(['text','skill','expected_answer','criteria'].map(k => [k,String(q[k] || '')]));
  });
  items = imported; draw(); $('status').textContent = 'Imported questions are ready to review. Save to keep them.';
});
$('practice').onclick = run(() => {
  if (!items.every(q => q.text.trim())) throw Error('Complete or remove blank questions first.');
  sessionStorage.setItem('ios-bank-import', JSON.stringify(items)); location.href='./#setup/custom';
});
$('delete').onclick = run(async () => {
  if (!active || !confirm('Delete this question bank?')) return;
  await api('banks/'+active.id,'DELETE'); await refresh(); select(null); $('status').textContent='Bank deleted.';
});
$('export').onclick = run(async () => {
  const data = await api('account/export'), url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=make('a'); a.href=url; a.download='interviewos-account.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),2000);
});
select(null);
run(async () => {
  const access=await api('workspace'); await refresh();
  if (access.operator) {
    const usage=await api('admin/usage'); $('usage').hidden=false; $('usage').textContent='Operator usage\n'+JSON.stringify(usage,null,2);
  }
})();
