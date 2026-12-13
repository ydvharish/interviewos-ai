-- Interview domain schema, version 1. The API supplies the authenticated owner.
CREATE TABLE IF NOT EXISTS interview_sessions (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    config TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active','paused','completed','terminated')),
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL,
    deadline REAL NOT NULL,
    paused_at REAL,
    finished_at REAL,
    reason TEXT,
    warning_count INTEGER NOT NULL DEFAULT 0 CHECK (warning_count BETWEEN 0 AND 5),
    evaluation_source TEXT,
    evaluation TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_interview
    ON interview_sessions(owner) WHERE status IN ('active','paused');
CREATE INDEX IF NOT EXISTS interview_history ON interview_sessions(owner, created_at DESC);
CREATE TABLE IF NOT EXISTS interview_questions (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    text TEXT NOT NULL,
    skill TEXT NOT NULL,
    expected TEXT NOT NULL,
    criteria TEXT NOT NULL,
    source TEXT NOT NULL,
    parent_id TEXT,
    language TEXT NOT NULL DEFAULT 'en',
    UNIQUE(session_id,position)
);
CREATE TABLE IF NOT EXISTS interview_answers (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL UNIQUE REFERENCES interview_questions(id) ON DELETE CASCADE,
    event_id TEXT NOT NULL,
    body TEXT NOT NULL,
    skipped INTEGER NOT NULL CHECK(skipped IN (0,1)),
    submitted_at REAL NOT NULL,
    UNIQUE(session_id,event_id)
);
CREATE TABLE IF NOT EXISTS proctoring_events (
    session_id TEXT NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
    event_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    received_at REAL NOT NULL,
    occurred_at REAL,
    duration_ms INTEGER,
    counted INTEGER NOT NULL CHECK(counted IN (0,1)),
    PRIMARY KEY(session_id,event_id)
);
CREATE INDEX IF NOT EXISTS event_history ON proctoring_events(session_id, received_at);
