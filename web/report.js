// Self-contained exports. System fonts render Unicode locally, including
// writing systems outside the built-in PDF Latin fonts.
const utf8 = new TextEncoder();
function display(value) { return value === null || value === undefined || value === "" ? "—" : String(value); }
function filename(session,extension) {
  const id = String(session?.id || "practice").replace(/[^a-zA-Z0-9_-]/g,"-").slice(0,90);
  return "InterviewOS-"+id+"."+extension;
}
function download(blob,name) {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href; anchor.download = name;
  document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(href),30000);
}
function score(value) { return Number.isFinite(value) ? String(value)+"/100" : "Unscored"; }
function localDate(value) {
  if (!value) return "";
  const date = new Date(typeof value === "number" && value < 1e11 ? value*1000 : value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "";
}
export function reportSections(report, session = {}) {
  const sections = [], add = (style,text) => sections.push({style,text:String(text)});
  const config = report.config || session.config || {};
  add("eyebrow","INTERVIEWOS AI  /  PRACTICE REPORT");
  add("title",config.title || config.role || "Interview practice");
  add("small",[localDate(session.created_at),config.mode,config.difficulty,config.role].filter(Boolean).join("   ·   "));
  add("heading","Session summary");
  add("body","Status: "+display(report.status || session.status)+(report.partial?"  ·  Partial report":""));
  add("body","Feedback: "+display(report.source)+"   ·   Practice score: "+score(report.overall_score));
  add("body","Answered: "+display(report.answered)+"   ·   Skipped: "+display(report.skipped)+"   ·   Unanswered: "+display(report.unanswered));
  const duration = report.duration_seconds ?? ((session.completed_at || session.updated_at) - session.created_at);
  if (Number.isFinite(duration)) add("body","Elapsed time: "+Math.floor(duration/60)+" min "+Math.floor(duration%60)+" sec");
  const reason = report.termination_reason || report.reason || session.termination_reason;
  if (reason) add("body","Session end: "+String(reason).replaceAll("_"," "));
  if (report.score_note) add("small",report.score_note);
  const rubric = Object.entries(report.dimension_scores || {});
  if (rubric.length) {
    add("heading","Evaluation dimensions");
    for (const [name,value] of rubric) add("body",name.replaceAll("_"," ")+"   "+score(value));
  }
  const skillEntries = Object.entries(report.skills || {});
  if (skillEntries.length) {
    add("heading","Skill breakdown");
    for (const [name,value] of skillEntries) add("body",name+"   "+score(typeof value === "object" ? value?.score : value));
  }
  add("heading","Questions and feedback");
  for (const [i,q] of (report.questions || session.questions || []).entries()) {
    add("subheading",String(i+1)+". "+(q.text || q.question || "Question"));
    add("small",[q.skill,score(q.score)].filter(Boolean).join("   ·   "));
    add("body",q.skipped ? "Answer: skipped" : q.answer === null || q.answer === undefined ? "Answer: unanswered" : "Answer: "+q.answer);
    if (q.expected_answer) add("body","Reference answer: "+q.expected_answer);
    if (q.criteria?.length) add("body","Criteria: "+(Array.isArray(q.criteria) ? q.criteria.join(", ") : q.criteria));
    if (q.feedback) add("body","Feedback: "+q.feedback);
    for (const [label,values] of [["Evidence",q.evidence],["Reference matches",q.matched_concepts],["Strengths",q.strengths],["Missing concepts",q.missing_concepts],["Next steps",q.suggestions]]) {
      if (Array.isArray(values) && values.length) add("body",label+": "+values.join(" · "));
    }
  }
  if (report.seven_day_plan?.length) {
    add("heading","Seven-day practice plan");
    report.seven_day_plan.forEach((step,i) => add("body","Day "+(i+1)+". "+step));
  }
  add("heading","Monitoring summary");
  add("body","Counted warnings: "+display(report.proctoring?.warning_count ?? session.warning_count ?? 0));
  const events = report.proctoring?.events || session.events || [];
  for (const e of events) add("small",[localDate(e.received_at || e.occurred_at),String(e.kind || e.type || "").replaceAll("_"," "),(e.countable ?? e.counted)?"Counted warning":"Advisory / uncounted"].filter(Boolean).join("   ·   "));
  add("small","Practice feedback and monitoring observations are reported separately.");
  return sections;
}
export function downloadTranscript(report,session = {}) {
  const body = reportSections(report,session).map(s => s.text).join("\n\n");
  download(new Blob([body],{type:"text/plain;charset=utf-8"}),filename(session,"txt"));
}
function wrapped(ctx,text,width) {
  const lines = [];
  for (const para of String(text).replace(/\r\n?/g,"\n").split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/u).filter(Boolean)) {
      const proposed = line ? line+" "+word : word;
      if (ctx.measureText(proposed).width <= width) { line = proposed; continue; }
      if (line) { lines.push(line); line=""; }
      if (ctx.measureText(word).width <= width) { line = word; continue; }
      for (const letter of word) {
        if (line && ctx.measureText(line+letter).width > width) { lines.push(line); line=""; }
        line += letter;
      }
    }
    lines.push(line);
  }
  return lines;
}
const styles = {
  eyebrow:[16,700,24,6,"#126b61"],title:[42,700,54,12,"#123b36"],
  heading:[28,700,38,18,"#123b36"],subheading:[22,600,32,12,"#163b37"],
  body:[19,400,29,8,"#1c302d"],small:[16,400,24,6,"#49615c"]
};
function unicodeHex(s) {
  let hex = "FEFF";
  for (let i=0;i<s.length;i++) hex += s.charCodeAt(i).toString(16).padStart(4,"0");
  return hex;
}
export function pdfFromPages(pages,width,height) {
  if (!pages.length) throw new Error("A report must have at least one page.");
  const chunks = [], offsets = [0]; let length = 0;
  const write = value => { const b = typeof value === "string" ? utf8.encode(value) : value; chunks.push(b); length+=b.length; };
  const obj = (id,parts) => { offsets[id]=length; write(id+" 0 obj\n"); parts.forEach(write); write("\nendobj\n"); };
  write("%PDF-1.7\n%âãÏÓ\n");
  obj(1,["<< /Type /Catalog /Pages 2 0 R >>"]);
  obj(2,["<< /Type /Pages /Count "+pages.length+" /Kids ["+pages.map((_,i) => (4+i*3)+" 0 R").join(" ")+"] >>"]);
  obj(3,["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]);
  pages.forEach((p,i) => {
    const id = 4+i*3, w=595.28,h=841.89;
    obj(id,["<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+w+" "+h+"] /Resources << /Font << /F0 3 0 R >> /XObject << /PageImage "+(id+1)+" 0 R >> >> /Contents "+(id+2)+" 0 R >>"]);
    obj(id+1,["<< /Type /XObject /Subtype /Image /Width "+width+" /Height "+height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+p.image.length+" >>\nstream\n",p.image,"\nendstream"]);
    let operations = "q "+w+" 0 0 "+h+" 0 0 cm /PageImage Do Q\n";
    // An ActualText layer preserves the original Unicode transcription for
    // assistive tools, even when the glyphs are painted using device fonts.
    for (const line of p.lines) {
      operations += "/Span << /ActualText <"+unicodeHex(line.text)+"> >> BDC BT /F0 "+(line.size*w/width).toFixed(2)+" Tf 3 Tr 1 0 0 1 "+(line.x*w/width).toFixed(2)+" "+(h-line.y*h/height).toFixed(2)+" Tm ( ) Tj ET EMC\n";
    }
    obj(id+2,["<< /Length "+utf8.encode(operations).length+" >>\nstream\n",operations,"endstream"]);
  });
  const start = length;
  write("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");
  for (const offset of offsets.slice(1)) write(String(offset).padStart(10,"0")+" 00000 n \n");
  write("trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n");
  return new Blob(chunks,{type:"application/pdf"});
}
export async function buildReportPdf(report,session = {}) {
  const canvas = document.createElement("canvas"), width = 960,height = 1358;
  canvas.width=width; canvas.height=height;
  const ctx = canvas.getContext("2d",{alpha:false});
  if (!ctx) throw new Error("The browser could not render the PDF. Download the transcript instead.");
  const pages = [], margin=68;
  let y=margin, lines=[];
  const clean = () => { ctx.fillStyle="#ffffff"; ctx.fillRect(0,0,width,height); y=margin; lines=[]; };
  async function seal() {
    ctx.fillStyle="#61726e"; ctx.font="16px sans-serif";
    ctx.fillText("InterviewOS AI   /   Practice report",margin,height-34);
    ctx.fillText(String(pages.length+1),width-margin-20,height-34);
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",0.88));
    if (!jpeg || jpeg.type!=="image/jpeg") throw new Error("JPEG rendering is unavailable in this browser.");
    pages.push({image:new Uint8Array(await jpeg.arrayBuffer()),lines});
    clean();
  }
  clean();
  for (const section of reportSections(report,session)) {
    const [size,weight,leading,space,color] = styles[section.style];
    const font = weight+" "+size+"px system-ui, sans-serif";
    ctx.font=font; y+=space;
    for (const line of wrapped(ctx,section.text,width-2*margin)) {
      if (y+leading>height-margin) await seal();
      ctx.font=font; ctx.fillStyle=color; y+=leading;
      ctx.fillText(line,margin,y);
      lines.push({text:line,size,x:margin,y});
    }
  }
  await seal();
  return pdfFromPages(pages,width,height);
}
export async function downloadReport(report,session = {}) {
  download(await buildReportPdf(report,session),filename(session,"pdf"));
}
