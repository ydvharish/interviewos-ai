"""Remove completed local interviews past an operator-selected retention period."""
import argparse
import sqlite3
import time
from pathlib import Path


def prune(db, days, apply=False):
    if not 1 <= days <= 3650:
        raise ValueError("Choose 1 to 3650 retention days.")
    cutoff = time.time() - days * 86400
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("BEGIN IMMEDIATE")
    try:
        condition = "status IN ('completed','terminated') AND finished_at IS NOT NULL AND finished_at < ?"
        count = db.execute("SELECT COUNT(*) FROM interview_sessions WHERE "+condition, (cutoff,)).fetchone()[0]
        if apply:
            db.execute("DELETE FROM interview_consents WHERE sid IN (SELECT id FROM interview_sessions WHERE "+condition+")", (cutoff,))
            db.execute("DELETE FROM interview_sessions WHERE "+condition, (cutoff,))
        db.commit()
        return count
    except BaseException:
        db.rollback()
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("--days", type=int, required=True)
    parser.add_argument("--apply", action="store_true", help="Apply deletion. Omit for a dry run.")
    args = parser.parse_args()
    if not args.database.is_file():
        parser.error("Choose an existing application database.")
    with sqlite3.connect(args.database) as conn:
        count = prune(conn, args.days, args.apply)
    print(f"{count} interviews " + ("removed" if args.apply else "eligible for removal"))
