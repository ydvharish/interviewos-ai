"""PDF rendering runs locally and never sends interview answers to a rendering service."""
import io
from xml.sax.saxutils import escape
from .auth import ApiError


def render(report, session):
    try:
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer
    except ImportError:
        raise ApiError(503, "Install the reportlab dependency to enable PDF downloads.") from None
    stream = io.BytesIO()
    doc = SimpleDocTemplate(stream, title="InterviewOS AI practice report", leftMargin=18*mm, rightMargin=18*mm)
    styles = getSampleStyleSheet()
    items = []
    def add(value, style="BodyText"):
        items.append(Paragraph(escape(str(value)).replace("\n","<br/>"),styles[style]))
    add("InterviewOS AI", "Title")
    add(session.get("title") or session["config"].get("role") or "Practice interview", "Heading1")
    add("Practice score: " + str(report.get("overall_score", "Unavailable")))
    add("Evaluation source: " + str(report.get("source","deterministic practice rubric")))
    add("Session status: " + session["status"])
    add("Skill breakdown","Heading2")
    for skill,score in report.get("skills",{}).items():
        add(f"{skill}: {score}")
    add("Questions and feedback","Heading2")
    by_id = {q["id"]:q for q in session["questions"]}
    for index,q in enumerate(report.get("questions",[]),1):
        asked = by_id.get(q.get("id") or q.get("question_id"), {})
        add(f"{index}. " + str(q.get("text") or asked.get("text","Question")), "Heading3")
        add("Answer: " + str(asked.get("answer") or "No answer submitted"))
        add("Score: " + str(q.get("score","—")))
        add(q.get("feedback",""))
    add("Seven-day practice plan","Heading2")
    for item in report.get("seven_day_plan",[]):
        add(item)
    add("Proctoring summary","Heading2")
    add(f"Warnings: {session.get('warning_count',0)}. Camera observations are advisory and do not change your practice score.")
    doc.build(items)
    return stream.getvalue()
