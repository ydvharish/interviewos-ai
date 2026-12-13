const FILE_LIMIT = 4 * 1024 * 1024;
const TEXT_LIMIT = 96000;
const XML_LIMIT = 2_000_000;
const FORMATS = {
  txt: ["text/plain"],
  pdf: ["application/pdf"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/zip"]
};
const SKILLS = {
  Python:["Python"], SQL:["SQL","PostgreSQL","MySQL","SQLite","T-SQL"],
  JavaScript:["JavaScript","ECMAScript"], TypeScript:["TypeScript"], React:["React","ReactJS","React.js"],
  Java:["Java"], "C++":["C++","cpp"], "C#":["C#","csharp"], Go:["Golang","Go programming"], Rust:["Rust"],
  Docker:["Docker","Dockerfile"], Kubernetes:["Kubernetes","K8s"], Linux:["Linux","Ubuntu","Debian"],
  Git:["Git","GitHub Actions"], "Data structures":["Data structures","DSA","algorithms"],
  "Machine learning":["Machine learning","scikit-learn","PyTorch","TensorFlow"], LLM:["LLM","LLMs","prompt engineering","large language model","RAG"],
  "System design":["System design","distributed systems"], Testing:["pytest","unit testing","Selenium","Playwright","QA"],
  Cloud:["AWS","Azure","GCP","Google Cloud"], Backend:["REST API","RESTful","FastAPI","Flask","Django","backend"],
  "Data science":["data science","Pandas","NumPy","data analytics"], Communication:["communication","public speaking"],
  "HTML/CSS":["HTML","CSS"], Security:["cybersecurity","security","OWASP"], Node:["Node.js","NodeJS"],
  "Microsoft Excel":["Excel"], "Power BI":["Power BI"], Tableau:["Tableau"], PHP:["PHP"], Angular:["Angular"],
  AWS:["AWS","Amazon Web Services"], MongoDB:["MongoDB"], Redis:["Redis"], "CI/CD":["CI/CD","CI-CD"]
};
const headings = {
  skills: /^(?:(?:technical|key|core|relevant)\s+)?(?:skills|competencies|technologies|tech stack)$/i,
  projects: /^(?:(?:academic|personal|selected|key|technical)\s+)?projects?$/i,
  experience: /^(?:(?:professional|work|relevant|internship|industry)\s+)?(?:experience|employment history|internships?)$/i,
  education: /^(?:education(?:al background)?|academic(?: qualifications?| background)?)$/i,
  certifications: /^(?:certifications?|licenses?(?: and certifications?)?|courses?)$/i,
  achievements: /^(?:achievements?|honou?rs?(?: and awards?)?|awards?)$/i,
  other: /^(?:summary|profile|objective|languages|interests|references|contact(?: information)?|about me|activities|publications)$/i
};
function cleanLine(line) {
  return line.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"").replace(/[ \t]+/g," ").trim();
}
function matchedSkill(text, term) {
  const escaped=term.replace(/[.*+?^$\{\}()|[\]\\]/g,"\\$&");
  return new RegExp("(?<![\\p{L}\\p{N}_+#])"+escaped+"(?![\\p{L}\\p{N}_+#])","iu").test(text);
}
export function parseResumeText(input, filename="pasted-resume.txt") {
  if (typeof input !== "string" || input.length>TEXT_LIMIT) throw new Error("Use at most 96,000 characters of resume text.");
  if (/[\u0000-\u0008\u000e-\u001f]/.test(input)) throw new Error("This file contains binary data. Choose a UTF-8 text resume.");
  const lines=input.split(/\r\n?|\n/g).map(cleanLine).filter(Boolean);
  if(lines.join(" ").length < 10) throw new Error("No readable resume text found. For a scanned document, paste its text or export a text-based PDF.");
  const text=lines.join("\n");
  const skills=Object.entries(SKILLS).filter(([,aliases])=>aliases.some(a=>matchedSkill(text,a))).map(([name])=>name);
  const sections={projects:[],experience:[],education:[],certifications:[],achievements:[]};
  let current="";
  for (const line of lines) {
    const colon=line.indexOf(":");
    const label=(colon>=0 ? line.slice(0,colon) : line).trim();
    const section=Object.entries(headings).find(([,pattern])=>pattern.test(label));
    if(section) {
      current=section[0];
      if(colon>=0 && sections[current] && sections[current].length<5 && line.slice(colon+1).trim())
        sections[current].push(line.slice(colon+1).trim().slice(0,260));
      continue;
    }
    if(sections[current] && sections[current].length<5) sections[current].push(line.slice(0,260));
  }
  // Return explicit sections and a skills summary. Never persist the source file.
  const summary=skills.length ? "Detected skills: "+skills.join(", ")+". Review these before practice." :
    "No matching skills detected. Add your target skills before starting.";
  return {filename:String(filename).split(/[\\/]/).pop().slice(0,200),skills,summary,text_excerpt:summary,
    sections,source:"device",warnings:skills.length?[]:["You can enter skills manually."]};
}

function zipParts(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=at=>view.getUint16(at,true), u32=at=>view.getUint32(at,true);
  const invalid=()=>{throw new Error("The DOCX package is unsupported or damaged. Export it again or paste the text.");};
  let end=-1;
  for(let at=bytes.length-22;at>=Math.max(0,bytes.length-65557);at--) {
    if(u32(at)===0x06054b50 && at+22+u16(at+20)===bytes.length) {end=at;break;}
  }
  if(end<0 || u16(end+4)!==0 || u16(end+6)!==0) invalid();
  const count=u16(end+10), root=u32(end+16), limit=root+u32(end+12);
  if(!count || count>1024 || count!==u16(end+8) || limit!==end) invalid();
  let at=root,total=0;
  const needed=new Map();
  for(let i=0;i<count;i++) {
    if(at+46>limit || u32(at)!==0x02014b50) invalid();
    const flags=u16(at+8), method=u16(at+10), crc=u32(at+16), packed=u32(at+20), size=u32(at+24);
    const len=u16(at+28), next=at+46+len+u16(at+30)+u16(at+32), local=u32(at+42);
    if(next>limit || flags&1 || u16(at+34)!==0 || packed>bytes.length || local>=root) invalid();
    total+=size;
    if(total>32*1024*1024) throw new Error("This DOCX expands beyond the 32 MiB document limit.");
    const name=new TextDecoder().decode(bytes.subarray(at+46,at+46+len));
    if(name==="word/document.xml" || name==="[Content_Types].xml") {
      if(needed.has(name) || size>XML_LIMIT || ![0,8].includes(method)) invalid();
      if(local+30>root || u32(local)!==0x04034b50 || u16(local+8)!==method || (u16(local+6)&1)) invalid();
      const nameLen=u16(local+26), offset=local+30+nameLen+u16(local+28);
      if(offset+packed>root || new TextDecoder().decode(bytes.subarray(local+30,local+30+nameLen))!==name) invalid();
      needed.set(name,{data:bytes.subarray(offset,offset+packed),method,size,crc});
    }
    at=next;
  }
  if(at!==limit || needed.size!==2) invalid();
  return needed;
}
const crcTable=Uint32Array.from({length:256},(_,v)=>{
  for(let i=0;i<8;i++) v=(v>>>1)^((v&1)?0xedb88320:0); return v>>>0;
});
async function xmlPart(part) {
  const {data,method,size,crc}=part;
  let bytes=data;
  if(method===8) {
    if(!globalThis.DecompressionStream) throw new Error("DOCX support needs a browser with decompression support. Try UTF-8 TXT or paste the text.");
    let reader;
    try {reader=new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();}
    catch {throw new Error("This browser cannot inflate DOCX files. Paste the resume text instead.");}
    bytes=new Uint8Array(size);
    let at=0;
    try {
      for(;;) {
        const {done,value}=await reader.read(); if(done) break;
        if(at+value.length>size) throw new Error("DOCX text exceeds its declared limit.");
        bytes.set(value,at);at+=value.length;
      }
      if(at!==size) throw new Error("DOCX text is incomplete.");
    } finally {await reader.cancel().catch(()=>{});}
  }
  if(bytes.length!==size) throw new Error("The DOCX text length is invalid.");
  let check=0xffffffff;
  for(const byte of bytes) check=(check>>>8)^crcTable[(check^byte)&255];
  if(((check^0xffffffff)>>>0)!==crc) throw new Error("This DOCX failed its integrity check. Export a fresh copy.");
  const raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(raw)) throw new Error("Unsupported XML declaration in DOCX.");
  const xml=new DOMParser().parseFromString(raw,"application/xml");
  if(xml.querySelector("parsererror")) throw new Error("The DOCX contains unreadable XML.");
  return xml;
}
async function docxText(bytes) {
  const parts=zipParts(bytes);
  const types=await xmlPart(parts.get("[Content_Types].xml"));
  const typeNamespace="http://schemas.openxmlformats.org/package/2006/content-types";
  const isDoc=types.documentElement.namespaceURI===typeNamespace &&
    [...types.getElementsByTagNameNS(typeNamespace,"Override")].some(el=>
    el.getAttribute("PartName")==="/word/document.xml" &&
    el.getAttribute("ContentType")==="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml");
  if(!isDoc) throw new Error("Choose a standard DOCX document without macros.");
  const doc=await xmlPart(parts.get("word/document.xml"));
  const ns=doc.documentElement.namespaceURI;
  if(!["http://schemas.openxmlformats.org/wordprocessingml/2006/main","http://purl.oclc.org/ooxml/wordprocessingml/main"].includes(ns) ||
      doc.documentElement.localName!=="document") throw new Error("This file has no Word document body.");
  let result="";
  for(const para of doc.getElementsByTagNameNS(ns,"p")) {
    const line=[...para.getElementsByTagNameNS(ns,"t")].map(el=>el.textContent).join("");
    result+=line+"\n";
    if(result.length>TEXT_LIMIT) throw new Error("The DOCX exceeds the 96,000-character resume limit.");
  }
  return result;
}
async function pdfText(data) {
  const base=new URL("./assets/resume/",import.meta.url);
  let sdk;
  try {sdk=await import(new URL("build/pdf.min.mjs",base).href);}
  catch {throw new Error("The local PDF reader is unavailable. Open the demo online once, use DOCX/TXT, or paste your resume text.");}
  const port=new Worker(new URL("build/pdf.worker.min.mjs",base),{type:"module",name:"resume-text"});
  let timeout,worker,task;
  const deadline=new Promise((_,reject)=>{
    port.onerror=()=>reject(new Error("The local PDF worker could not open. Try DOCX/TXT or paste the text."));
    timeout=setTimeout(()=>reject(new Error("PDF extraction timed out. Try a smaller text-based PDF or paste its text.")),15000);
  });
  async function extract() {
    worker=sdk.PDFWorker.create({port});
    task=sdk.getDocument({data,worker,cMapUrl:new URL("cmaps/",base).href,cMapPacked:true,
      disableAutoFetch:true,disableStream:true,disableRange:true,isEvalSupported:false,disableFontFace:true,useSystemFonts:false,
      useWasm:false,isImageDecoderSupported:false,enableXfa:false,stopAtErrors:true,verbosity:0});
    const doc=await task.promise;
    if(doc.numPages>25) throw new Error("Choose a resume PDF with at most 25 pages.");
    let content="";
    for(let i=1;i<=doc.numPages;i++) {
      const page=await doc.getPage(i), reader=page.streamTextContent().getReader();
      try {
        for(;;) {
          const {value,done}=await reader.read(); if(done) break;
          for(const item of value.items) {
            if(typeof item.str!=="string") continue;
            content+=item.str+(item.hasEOL?"\n":" ");
            if(content.length>TEXT_LIMIT) throw new Error("The PDF exceeds the 96,000-character resume limit.");
          }
        }
      } finally {reader.releaseLock();}
      content+="\n";page.cleanup();
    }
    return content;
  }
  try {return await Promise.race([extract(),deadline]);}
  catch (e) {
    if(e?.name==="PasswordException") throw new Error("Choose an unlocked PDF or paste its text.");
    if(["InvalidPDFException","FormatError","UnknownErrorException"].includes(e?.name))
      throw new Error("The PDF could not be read. Export a new text-based PDF or paste its text.");
    throw e;
  } finally {
    clearTimeout(timeout);
    port.onerror=null;
    try {
      Promise.resolve(task?.destroy()).catch(()=>{});
      worker?.destroy();
    } finally {port.terminate();}
  }
}
export async function parseLocalResume(file) {
  if(!file?.size || file.size>FILE_LIMIT) throw new Error("Choose a nonempty resume up to 4 MiB.");
  const name=String(file.name || "").split(/[\\/]/).pop(), ext=name.split(".").pop().toLowerCase();
  const mime=String(file.type || "").split(";")[0].toLowerCase();
  if(!name.includes(".") || !Object.hasOwn(FORMATS,ext)) throw new Error("Choose a TXT, PDF or DOCX resume.");
  if(mime && mime!=="application/octet-stream" && !FORMATS[ext].includes(mime)) throw new Error("The file type and filename do not match.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  let text;
  if(ext==="txt") {
    try {text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}
    catch {throw new Error("Save your TXT resume using UTF-8 or paste its text.");}
  } else if(ext==="pdf") {
    if(new TextDecoder().decode(bytes.subarray(0,5))!=="%PDF-") throw new Error("The file is missing a PDF header.");
    text=await pdfText(bytes);
  } else {
    if(bytes[0]!==0x50 || bytes[1]!==0x4b) throw new Error("The file is not a DOCX package.");
    text=await docxText(bytes);
  }
  return parseResumeText(text,name);
}
export const parseResumeFile=parseLocalResume;
