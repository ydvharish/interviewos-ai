"""Extract a bounded text profile and allowlisted skills; never persist uploaded bytes."""
import hashlib
import io
import os
import json
import pathlib
import re
import subprocess
import sys
import time
import uuid
import zipfile
import xml.etree.ElementTree as ET

from .auth import ApiError, string

MAX_BYTES = 4 * 1024 * 1024
SKILLS = {
    "Python": ("python",), "SQL": ("sql","postgresql","mysql","sqlite","t-sql"),
    "JavaScript": ("javascript","ecmascript"), "TypeScript": ("typescript",),
    "React": ("react","reactjs","react.js"), "Java": ("java",), "C++": ("c++","cpp"),
    "C#": ("c#","csharp"), "Go": ("golang","go"), "Rust": ("rust",),
    "Docker": ("docker","dockerfile"), "Kubernetes": ("kubernetes","k8s"),
    "Linux": ("linux","ubuntu","debian"), "Git": ("git","github actions"),
    "Data Structures": ("data structures","dsa","algorithms"), "Machine Learning": ("machine learning","scikit-learn","pytorch","tensorflow"),
    "LLMs": ("llm","llms","prompt engineering","large language model","rag"),
    "System Design": ("system design","distributed systems"), "Testing": ("pytest","unit testing","selenium","playwright","qa"),
    "Cloud": ("aws","azure","gcp","google cloud"), "APIs": ("rest","restful","fastapi","flask","django","api","apis"),
    "Data Analysis": ("pandas","numpy","data analysis","data analytics"), "Communication": ("communication","presentation"),
    "HTML/CSS": ("html","css"), "Security": ("cybersecurity","security","owasp"),
}


def infer_skills(text):
    return [key for key, aliases in SKILLS.items()
            if any(re.search(r"(?<![\w+#])" + re.escape(term) + r"(?![\w+#])", text, re.I) for term in aliases)]


def extract(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise ApiError(413, "Choose a nonempty resume under 4 MiB.")
    suffix = pathlib.PurePath(filename).suffix.lower()
    if suffix not in (".txt",".pdf",".docx"):
        raise ApiError(415, "Choose a TXT, PDF or DOCX resume.")
    try:
        if suffix == ".txt":
            text = data.decode("utf-8-sig")
        elif suffix == ".pdf":
            if not data.startswith(b"%PDF-"):
                raise ValueError("Invalid header")
            worker = pathlib.Path(__file__).resolve().with_name("pdf_worker.py")
            try:
                result = subprocess.run([os.environ.get("INTERVIEWOS_PYTHON") or sys.executable,str(worker)],input=data,stdout=subprocess.PIPE,
                                        stderr=subprocess.DEVNULL,timeout=8,check=False,
                                        creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
            except subprocess.TimeoutExpired:
                raise ApiError(422, "PDF extraction exceeded the time limit. Upload a text version.") from None
            if result.returncode==3:
                raise ImportError("pypdf")
            if result.returncode==2:
                raise ApiError(422, "Choose an unlocked PDF with at most 25 pages.")
            if result.returncode!=0:
                raise ApiError(422, "PDF parsing failed. Try a plain text version.")
            text = result.stdout.decode("utf8")
        else:
            with zipfile.ZipFile(io.BytesIO(data)) as doc:
                part = doc.getinfo("word/document.xml")
                if part.file_size > 2_000_000 or len(doc.infolist()) > 2048:
                    raise ApiError(422, "This DOCX is too complex to process.")
                xml = doc.read(part)
                if b"<!DOCTYPE" in xml.upper() or b"<!ENTITY" in xml.upper():
                    raise ValueError("Unexpected XML declarations")
                root = ET.fromstring(xml)
                text = " ".join(n.text or "" for n in root.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t"))
    except ImportError:
        raise ApiError(503, "PDF parsing is unavailable. Install the server requirements or upload plain text.") from None
    except ApiError:
        raise
    except Exception:
        raise ApiError(422, "The file could not be read. Try a text-based PDF, DOCX or UTF-8 TXT.") from None
    cleaned = " ".join(text.replace("\0","").split())[:96000]
    if len(cleaned) < 10:
        raise ApiError(422, "No usable text found. For a scanned resume, export a text version first.")
    skills = infer_skills(cleaned)
    summary = "Detected skills: " + ", ".join(skills) + "." if skills else "No known skills detected. Add skills to personalize your interview."
    return summary, skills


def resume_dict(row):
    return {"id":row["id"],"filename":row["filename"],"summary":row["summary"],"skills":json.loads(row["skills"]),"created_at":row["created_at"]}


def save(db, owner, data, filename, mime="application/octet-stream"):
    suffix=pathlib.PureWindowsPath(filename).suffix.lower()
    types={".pdf":{"application/pdf"},".txt":{"text/plain"},
           ".docx":{"application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/zip"}}
    declared=mime.lower().split(";",1)[0].strip()
    if declared!="application/octet-stream" and declared not in types.get(suffix,set()):
        raise ApiError(415,"The file type does not match its filename.")
    filename = pathlib.PureWindowsPath(filename).name
    string(filename, "Filename", 200, 1)
    digest = hashlib.sha256(data).hexdigest()
    existing = db.execute("SELECT * FROM resumes WHERE owner_id=? AND digest=?", (owner,digest)).fetchone()
    if existing:
        return resume_dict(existing)
    summary, skills = extract(data,filename)
    db.execute("INSERT OR IGNORE INTO resumes VALUES(?,?,?,?,?,?,?)",
               (str(uuid.uuid4()),owner,digest,filename,summary,json.dumps(skills),int(time.time())))
    return resume_dict(db.execute("SELECT * FROM resumes WHERE owner_id=? AND digest=?", (owner,digest)).fetchone())
