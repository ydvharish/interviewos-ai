# Workspace management

Signed-in users can open Question library to create, rename, reorder, duplicate, delete, save and practise banks. Import a JSON array of question strings or objects, or UTF-8 CSV with a text column and optional skill, expected_answer and criteria. The limit is 100 questions per bank and 50 banks per account. Import replaces the unsaved editor contents. Saving uses a revision check to prevent a stale tab overwriting a newer edit.

GET and POST /api/banks list and create banks. GET, PATCH and DELETE /api/banks/{id} work on one owned bank. PATCH includes the updated_at revision from the previous read. GET /api/account/export returns the signed-in user's account, banks, résumés, interviews, answers, consents and events. Keep the downloaded file private. Browser-local guest data is managed separately in the practice UI.

GET /api/workspace returns the signed-in account identifier and operator flag. Configure ADMIN_USER_IDS as a comma-separated list of verified local account UUIDs and restart the process. Operator access must be granted by the server operator after identifying the account. GET /api/admin/usage requires this role and reports aggregate session counts and database size. User identity, passwords and transcripts are excluded from that view.

Local Faster-Whisper requires installing the optional faster-whisper Python package in a compatible environment and setting LOCAL_WHISPER_MODEL_PATH to a previously downloaded CTranslate2 Whisper model directory. Inference uses CPU int8 and local files. No raw recordings are retained by this helper.
