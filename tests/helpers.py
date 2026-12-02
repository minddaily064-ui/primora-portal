"""Shared test helpers: talk to the local server's Supabase-style API.
Usage: from helpers import Portal; P = Portal(port); A = P.login('admin','admin-pass-123')"""
import json, urllib.request, urllib.error, re

class ApiErr(Exception):
    def __init__(self, status, msg): super().__init__(f"{status}: {msg}"); self.status = status; self.msg = msg

class Portal:
    def __init__(self, port=8787):
        self.base = f"http://localhost:{port}"
        cfg = urllib.request.urlopen(self.base + "/config.js").read().decode()
        self.anon = json.loads(re.search(r"= (.*);", cfg).group(1))["SUPABASE_ANON_KEY"]

    def _req(self, path, body=None, token=None, method="POST"):
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(self.base + path, data=data, method=method, headers={
            "apikey": self.anon, "Authorization": "Bearer " + (token or self.anon), "Content-Type": "application/json"})
        try:
            txt = urllib.request.urlopen(r).read().decode()
            return json.loads(txt) if txt else None
        except urllib.error.HTTPError as e:
            t = e.read().decode()
            try: m = json.loads(t).get("message") or t
            except Exception: m = t
            raise ApiErr(e.code, m)

    def login(self, username, password):
        s = self._req("/auth/v1/token?grant_type=password", {"email": f"{username}@users.primora.app", "password": password})
        return s["access_token"]

    def rpc(self, token, fn, p=None):
        return self._req(f"/rest/v1/rpc/{fn}", {"p": p or {}}, token)

    def fn(self, token, name, body):
        """Compatibility shim: the old edge functions now live in SQL."""
        if name == "admin-users" and body.get("action") == "create":
            return self.rpc(token, "admin_create_user", {k: v for k, v in body.items() if k != "action"})
        if name == "admin-users" and body.get("action") == "reset_password":
            return self.rpc(token, "admin_reset_password", {"user_id": body.get("user_id")})
        if name == "copilot":
            return self.rpc(token, "copilot_ask", body)
        return self._req(f"/functions/v1/{name}", body, token)

    def create_user(self, admin_token, username, role, full_name="", tier_id=None, password=None):
        """Creates a user and sets a known password (default '<username>-pass-123'), clearing must_change."""
        r = self.rpc(admin_token, "admin_create_user", {"username": username, "role": role,
                                                 "full_name": full_name or username.title(), "tier_id": tier_id})
        tok = self.login(username, r["temp_password"])
        pw = password or f"{username}-pass-123"
        self._req("/auth/v1/user", {"password": pw}, tok, method="PUT")
        self.rpc(tok, "password_changed")
        return {"id": r["id"], "username": username, "password": pw}

    def create_user_temp(self, admin_token, username, role, full_name="", tier_id=None):
        """Creates a user and returns the temp password (must_change_password stays true)."""
        return self.rpc(admin_token, "admin_create_user", {"username": username, "role": role,
                                                    "full_name": full_name or username.title(), "tier_id": tier_id})
