// The test owns its loopback server and launches a fresh, temporary profile.
// npm install --no-save playwright; npx playwright install chromium
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {createRequire} from "node:module";

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const web = new URL("../web/",import.meta.url);
const staticPath=path=>/^\/[a-z0-9.-]*$/i.test(path) ||
  /^\/assets\/resume\/(?:build\/pdf(?:\.worker)?\.min\.mjs|cmaps\/[\w-]+\.bcmap)$/.test(path);
const contentType=name=>/\.(mjs|js)$/.test(name)?"text/javascript":name.endsWith(".json")?"application/json":name.endsWith(".css")?"text/css":name.endsWith(".bcmap")?"application/octet-stream":"text/html";
const server = createServer(async (req,res) => {
  const path = new URL(req.url,"http://localhost").pathname;
  if (!staticPath(path)) { res.writeHead(404).end(); return; }
  const name = path === "/" ? "index.html" : path.slice(1);
  const type = contentType(name);
  try {
    const data = await readFile(fileURLToPath(new URL(name,web)));
    res.writeHead(200,{"Content-Type":type+";charset=utf-8","Cache-Control":"no-store"}).end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
let browser;
try {
  browser = await chromium.launch({headless:true,executablePath:process.env.BROWSER_PATH || undefined});
  const ctx = await browser.newContext();
  const {port} = server.address();
  const origin = "http://127.0.0.1:"+port;
  if (process.env.OFFLINE_FIXTURE === "1") {
    // Isolated hosts can deny a headless process access even to loopback.
    // Seed the same static shell using Playwright's local response fixtures.
    await ctx.route(origin+"/**",async route => {
      const path = new URL(route.request().url()).pathname;
      if (!staticPath(path)) return route.fulfill({status:404,body:"Not found"});
      const file = path === "/" ? "index.html" : path.slice(1);
      try {await route.fulfill({body:await readFile(fileURLToPath(new URL(file,web))),contentType:contentType(file)});}
      catch {await route.fulfill({status:404,body:"Not found"});}
    });
    console.log("Seeding the isolated browser with local static response fixtures");
  }
  const page = await ctx.newPage();
  await page.goto("http://127.0.0.1:"+port+"/");
  const id = await page.evaluate(async () => {
    const check = (value,label) => { if (!value) throw Error(label); };
    const m = await import("./offline.js"), {buildReportPdf} = await import("./report.js");
    const one=m.offline.forOwner("first"), two=m.offline.forOwner("second");
    const cfg = {mode:"custom",custom_questions:["हिन्दी प्रश्न?", "What is a queue?"],strict:true,proctoring:true};
    const s=await one.create(cfg), sid=s.id;
    check((await two.list()).length===0,"Owner list isolation");
    try { await two.get(sid); throw Error("Cross-profile read"); } catch(e) { check(e.status===404,"Owner read isolation"); }
    const a={question_id:"q1",text:"मेरा पहला उत्तर",event_id:"same-key"};
    await Promise.all([one.answer(sid,a),one.answer(sid,a)]);
    check((await one.get(sid)).current_question_id==="q2","Atomic identical answer");
    await m.saveDraft("first",sid,"q2","My draft");
    check(await m.readDraft("second",sid,"q2")==="","Draft isolation");
    check(await m.readDraft("first",sid,"q2")==="My draft","Persisted draft");
    await m.queueAnswer("first","online-session",a);
    const fail=await m.flushAnswers("first",async()=>{throw Error("offline");});
    check(fail.remaining===1,"Failed sync retains answer");
    let calls=0;
    const send=async(id,payload)=>{calls++;check(id==="online-session" && payload.text===a.text,"Stable payload");};
    await Promise.all([m.flushAnswers("first",send),m.flushAnswers("first",send)]);
    check(calls===1 && (await m.pendingAnswers("first")).length===0,"Atomic acknowledgement");
    await one.finish(sid);
    const pdf=await buildReportPdf(await one.report(sid),await one.get(sid));
    check(pdf.size>1000 && (await pdf.slice(0,8).text())==="%PDF-1.7","Browser Unicode PDF");
    await m.registerOffline();
    await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller) await new Promise(r=>navigator.serviceWorker.addEventListener("controllerchange",r,{once:true}));
    return sid;
  });
  console.log("PASS owner isolation, concurrent submission, persistent drafts, outbox recovery, Unicode PDF, service worker installation");
  const pdfDownload = page.waitForEvent("download");
  await page.evaluate(async sid => {
    const {offline} = await import("./offline.js");
    const {downloadReport} = await import("./report.js");
    const profile = offline.forOwner("first");
    await downloadReport(await profile.report(sid),await profile.get(sid));
  },id);
  const pdfFile = await pdfDownload;
  assert.equal(await pdfFile.failure(),null);
  assert.equal(pdfFile.suggestedFilename(),"InterviewOS-"+id+".pdf");
  const pdf = await readFile(await pdfFile.path());
  const source = pdf.toString("latin1");
  const offset = Number(source.match(/startxref\n(\d+)\n%%EOF/)[1]);
  assert.match(source.slice(offset),/^xref\n/);
  const actualText = [...source.matchAll(/\/ActualText <FEFF([\da-f]*)>/gi)].map(([_,hex])=>{
    const buffer=Buffer.from(hex,"hex"); return buffer.swap16().toString("utf16le");
  }).join("\n");
  assert.ok(actualText.includes("मेरा पहला उत्तर"));
  assert.ok(actualText.includes("Monitoring summary"));
  console.log("PASS downloadable PDF, cross-reference table and Unicode answer text ("+pdf.length+" bytes)");
  await ctx.unrouteAll();
  await ctx.setOffline(true);
  await page.reload({waitUntil:"domcontentloaded"});
  assert.match(await page.title(),/InterviewOS/);
  if(existsSync(new URL("assets/resume/build/pdf.min.mjs",web))) {
    const fixtures=JSON.parse(execFileSync(process.env.PYTHON || "python",[fileURLToPath(new URL("../tests/resume_fixtures.py",import.meta.url))],{encoding:"utf8"}));
    const result=await page.evaluate(async pdf=>{
      const {parseLocalResume}=await import("./resume-local.js");
      const file=new File([Uint8Array.from(atob(pdf),c=>c.charCodeAt(0))],"offline.pdf",{type:"application/pdf"});
      return parseLocalResume(file);
    },fixtures.pdf);
    assert.ok(result.skills.includes("SQL"));
    console.log("PASS selectable-text resume PDF parsed after a fresh offline navigation");
  }
  await page.evaluate(async sid=>{
    const m=await import("./offline.js"),profile=m.offline.forOwner("first");
    const saved=await profile.get(sid);
    if(saved.questions[0].answer!=="मेरा पहला उत्तर") throw Error("Offline reload lost answer");
    let unreachable=false;
    try { await fetch("./api/me",{cache:"no-store"}); } catch { unreachable=true; }
    if(!unreachable) throw Error("Service worker must never serve cached API responses");
    const fresh=await profile.create({mode:"custom",custom_questions:["New offline interview?"]});
    await profile.answer(fresh.id,{question_id:"q1",event_id:"new",text:"Completed without a connection."});
    const report=await profile.report(fresh.id);
    if(report.answered!==1 || report.overall_score!==null) throw Error("Offline interview report");
    await m.clearLocalData("first");
    if((await profile.list()).length || await m.readDraft("first",sid,"q2")) throw Error("Explicit local deletion");
  },id);
  console.log("PASS browser offline reload, uncached API failure, restored submitted answer, new offline interview and report, local deletion");
} finally {
  await browser?.close();
  await new Promise(r=>server.close(r));
}
