"""Mock Google token exchange and verify the actual state, binding, session and ownership paths."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import auth, google_auth


class GoogleLoginTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = auth.connect(Path(tmp.name)/"oauth.sqlite")
        self.addCleanup(self.db.close)
        self.db.executescript(auth.SCHEMA+google_auth.SCHEMA)
        env = patch.dict("os.environ",{"GOOGLE_CLIENT_ID":"test-id","GOOGLE_CLIENT_SECRET":"test-only","APP_ORIGIN":"http://localhost:8000"})
        env.start()
        self.addCleanup(env.stop)

    def test_login_and_replay(self):
        state,url = google_auth.start(self.db)
        self.assertIn("code_challenge_method=S256",url)
        replies = [{"access_token":"test-only","token_type":"Bearer"},
                   {"email_verified":True,"sub":"subject123","email":"tester@example.org","name":"Tester"}]
        with patch.object(google_auth,"fetch_json",side_effect=replies):
            token = google_auth.complete(self.db,{"state":[state],"code":["test-code"]},state)
        verified = auth.identify(self.db,token)
        self.assertEqual(verified["name"],"Tester")
        with self.assertRaises(auth.ApiError) as denied:
            auth.change_password(self.db,verified["id"],{"current_password":"test","new_password":"another-test-password"})
        self.assertEqual(denied.exception.status,403)
        with self.assertRaises(auth.ApiError) as denied:
            auth.authenticate(self.db,{"email":"tester@example.org","password":"another-test-password"},False,"localhost")
        self.assertEqual(denied.exception.status,401)
        with self.assertRaises(auth.ApiError) as err:
            google_auth.complete(self.db,{"state":[state],"code":["test-code"]},state)
        self.assertEqual(err.exception.status,403)

    def test_mismatched_cookie(self):
        state,_ = google_auth.start(self.db)
        with self.assertRaises(auth.ApiError) as err:
            google_auth.complete(self.db,{"state":[state],"code":["test-code"]},"different")
        self.assertEqual(err.exception.status,403)

    def test_local_identity_is_separate(self):
        auth.authenticate(self.db,{"email":"tester@example.org","password":"a strong local password"},True,"localhost")
        state,_ = google_auth.start(self.db)
        replies = [{"access_token":"test-only","token_type":"Bearer"},
                   {"email_verified":True,"sub":"subject123","email":"tester@example.org","name":"Tester"}]
        with patch.object(google_auth,"fetch_json",side_effect=replies), self.assertRaises(auth.ApiError) as err:
            google_auth.complete(self.db,{"state":[state],"code":["test-code"]},state)
        self.assertEqual(err.exception.status,409)
