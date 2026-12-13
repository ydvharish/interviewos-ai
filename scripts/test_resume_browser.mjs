// Seed a fresh browser with this project's actual modules and verified assets.
// All PDF worker, DOCX decompression and extraction run inside Chromium.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {createRequire} from "node:module";

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || process.env.UI_PW || "playwright");
const base=new URL("../web/",import.meta.url);
const fixtures=JSON.parse(execFileSync(process.env.PYTHON || "python",[fileURLToPath(new URL("../tests/resume_fixtures.py",import.meta.url))],{encoding:"utf8"}));
const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_PATH || process.env.UI_BROWSER || undefined});
try {
  const context=await browser.newContext({serviceWorkers:"block"});
  const page=await context.newPage();
  const seen=[];
  const origin="https://resume.test";
  await context.route("**/*",async route=>{
    const req=route.request(), u=new URL(req.url());
    seen.push([u.origin,req.method(),u.pathname]);
    if(u.origin!==origin || req.method()!=="GET") return route.abort();
    if(u.pathname==="/demo/") return route.fulfill({contentType:"text/html",body:"<!doctype html><title>Resume local extraction</title>"});
    const file=u.pathname.slice("/demo/".length);
    if(!u.pathname.startsWith("/demo/") || !/^(?:resume-local\.js|assets\/resume\/(?:build\/pdf(?:\.worker)?\.min\.mjs|cmaps\/[\w-]+\.bcmap))$/.test(file))
      return route.fulfill({status:404,body:"Not found"});
    try {
      await route.fulfill({contentType:file.endsWith(".bcmap")?"application/octet-stream":"text/javascript",body:await readFile(fileURLToPath(new URL(file,base)))});
    } catch {await route.fulfill({status:404,body:"Reader asset missing. Run the PDF.js installer."});}
  });
  await page.goto(origin+"/demo/");
  const reports=await page.evaluate(async fixtures=>{
    const mod=await import("./resume-local.js"), results=[];
    for(const [ext,encoded] of Object.entries(fixtures)){
      const bytes=Uint8Array.from(atob(encoded),char=>char.charCodeAt(0));
      const file=new File([bytes],"resume."+ext,{type:{pdf:"application/pdf",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",txt:"text/plain"}[ext]});
      const started=performance.now();
      const r=await mod.parseLocalResume(file);
      results.push({format:ext,skills:r.skills,projects:r.sections.projects,education:r.sections.education,milliseconds:Math.round(performance.now()-started)});
    }
    return results;
  },fixtures);
  for(const r of reports){
    for(const key of ["Python","SQL","Git","React"]) assert.ok(r.skills.includes(key),r.format+" omitted "+key);
    assert.ok(r.projects.some(text=>text.includes("reporting tool")),r.format+" lost project text");
    assert.ok(r.education.some(text=>text.includes("B.Tech")),r.format+" lost education section");
    console.log("PASS "+r.format.toUpperCase()+" local skills + project + education ("+r.milliseconds+" ms)");
  }
  assert.ok(seen.every(([host,method])=>host===origin && method==="GET"));
  assert.ok(seen.some(([,,path])=>path.endsWith("pdf.worker.min.mjs")));
  console.log("PASS parsed three real synthetic files using only same-origin reads; no upload or third-party request");
} finally {await browser.close();}
