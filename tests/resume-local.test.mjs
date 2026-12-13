import test from "node:test";
import assert from "node:assert/strict";
import {parseResumeText, parseResumeFile} from "../web/resume-local.js";

test("local extraction preserves explicit evidence and returns a bounded skills summary",()=>{
  const input="Private Name private@example.com\nTechnical skills: JavaScript, React.js, Docker\nProjects\nDesigned a component library\nEducation: B.Tech\nAwards: Paper award";
  const shape=parseResumeText(input);
  assert.deepEqual(shape.skills,["JavaScript","React","Docker"]);
  assert.deepEqual(shape.sections.projects,["Designed a component library"]);
  assert.deepEqual(shape.sections.education,["B.Tech"]);
  assert.deepEqual(shape.sections.achievements,["Paper award"]);
  assert.ok(!JSON.stringify(shape).includes("private@example.com"));
  assert.equal(shape.source,"device");
});
test("text format limits, MIME validation and missing data produce actionable errors",async()=>{
  assert.throws(()=>parseResumeText("x".repeat(96001)),/96,000/);
  assert.throws(()=>parseResumeText("ab"),/No readable/);
  await assert.rejects(parseResumeFile(new File(["python developer"],"other.html",{type:"text/html"})),/TXT, PDF or DOCX/);
  await assert.rejects(parseResumeFile(new File(["plain resume"],"resume.docx",{type:"image/png"})),/do not match/);
  await assert.rejects(parseResumeFile(new File([new Uint8Array(4194305)],"resume.txt")),/4 MiB/);
  await assert.rejects(parseResumeFile(new File([new Uint8Array([255,255])],"resume.txt")),/UTF-8/);
  const result=await parseResumeFile(new File(["Ruby scientist, herbalist"],"Resume.txt",{type:"text/plain"}));
  assert.equal(result.skills.length,0); assert.equal(result.warnings.length,1);
});
