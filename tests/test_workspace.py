import sqlite3
from unittest.mock import patch
import unittest

from backend import auth, core, workspace
from scripts.retention import prune


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:", isolation_level=None)
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript(auth.SCHEMA)
        core.init_db(self.db)
        workspace.init_db(self.db)
        self.user = {"id":"a", "name":"Demo", "email":"demo@example.invalid"}
        for uid in ("a","b"):
            self.db.execute("INSERT INTO users VALUES(?,?,?,?,?)",(uid,uid+"@test.invalid",uid,"test",0))

    def call(self, method, path, body=None, user=None):
        return workspace.dispatch(method, path.split("/"), user or self.user, self.db, body or {}, None)

    def test_versioning_and_ownership(self):
        status, bank = self.call("POST","banks",{"name":"Python","questions":[{"text":"Explain generators."}]})
        self.assertEqual(status, 201)
        route = "banks/"+bank["id"]
        with self.assertRaises(auth.ApiError) as err:
            self.call("GET", route, user={**self.user,"id":"b"})
        self.assertEqual(err.exception.status,404)
        status, newer = self.call("PATCH", route, {**bank,"name":"Interview"})
        self.assertGreater(newer["updated_at"], bank["updated_at"])
        with self.assertRaises(auth.ApiError) as err:
            self.call("PATCH",route,bank)
        self.assertEqual(err.exception.status,409)
        self.assertEqual(self.call("GET","account/export")[1]["banks"][0]["name"],"Interview")
        self.call("DELETE",route)
        self.assertEqual(self.call("GET","banks")[1],[])

    def test_permissions_and_retention(self):
        with patch.dict("os.environ",{"ADMIN_USER_IDS":"another"}):
            with self.assertRaises(auth.ApiError) as err:
                self.call("GET","admin/usage")
            self.assertEqual(err.exception.status,403)
        self.db.execute("INSERT INTO interview_sessions(id,owner,config,status,created_at,updated_at,deadline,finished_at) VALUES('old','a','{}','completed',1,2,3,2)")
        self.assertEqual(prune(self.db,14),1)
        self.assertEqual(prune(self.db,14,True),1)
        self.assertEqual(prune(self.db,14),0)
