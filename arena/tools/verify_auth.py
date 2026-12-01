"""Acceptance test for sign-in / forgot-password / reset endpoints.

Usage: python tools/verify_auth.py https://wulin-arena.<sub>.workers.dev
Uses curl (proxy-aware) and wrangler to seed a reset token, since reset links are
delivered by email and this test environment has no mailbox access.
"""
import hashlib
import json
import secrets
import subprocess
import sys
import time

BASE = sys.argv[1] if len(sys.argv) > 1 else "https://wulin-arena.yujiangbiao2000.workers.dev"
NODE = r"C:/Users/Administrator/.workbuddy/binaries/node/versions/22.22.2-6/node.exe"
WRANGLER = r"C:/Users/Administrator/.workbuddy/binaries/node/workspace/node_modules/wrangler/bin/wrangler.js"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36"
results = []


def check(name, cond, extra=""):
    results.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + (" :: " + str(extra)[:160] if extra else ""))


def curl(path, body=None, method=None):
    cmd = ["curl", "-sS", "-x", "http://127.0.0.1:7897", "-A", UA, "--max-time", "30", BASE + path]
    if body is not None:
        cmd += ["-X", method or "POST", "-H", "Content-Type: application/json", "-d", json.dumps(body)]
    elif method:
        cmd += ["-X", method]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    try:
        return json.loads(r.stdout)
    except Exception:
        return {"_raw": r.stdout[:300], "_err": r.stderr[:200]}


def d1(sql):
    r = subprocess.run([NODE, WRANGLER, "d1", "execute", "smallfigure_downloads", "--remote", "--command", sql],
                       capture_output=True, text=True, cwd=r"D:/WB/smallfigure.com/arena", timeout=120)
    return r.stdout, r.stderr


stamp = int(time.time())
email = "reset_test_%d@test.com" % stamp
reg = curl("/api/auth/register", {"email": email, "password": "oldpass123"})
check("register test account", reg.get("ok") is True, reg)
uid = reg.get("user", {}).get("id")

# Email delivery succeeds only if the Worker returns ok (send failure returns 500).
forgot = curl("/api/auth/forgot", {"email": email})
check("forgot sends reset email", forgot.get("ok") is True, forgot)
unknown = curl("/api/auth/forgot", {"email": "no_such_%d@test.com" % stamp})
check("unknown email gets generic reply", unknown.get("ok") is True, unknown)

# Seed a known token (reset links themselves are only delivered by email).
token = secrets.token_hex(32)
thash = hashlib.sha256(token.encode()).hexdigest()
expiry = int(time.time() * 1000) + 30 * 60 * 1000
out, err = d1("INSERT INTO arena_password_resets (token_hash,user_id,expires_at) VALUES ('%s',%d,%d)" % (thash, uid, expiry))
check("seed reset token in D1", "Error" not in err + out, (out + err)[-200:])

reset = curl("/api/auth/reset", {"token": token, "password": "newpass456"})
check("reset sets new password", reset.get("ok") is True, reset)
reuse = curl("/api/auth/reset", {"token": token, "password": "another789"})
check("reset token cannot be reused", reuse.get("ok") is False and "expired" in str(reuse.get("error", "")).lower(), reuse)
login_new = curl("/api/auth/login", {"email": email, "password": "newpass456"})
check("login with new password", login_new.get("ok") is True, login_new)
login_old = curl("/api/auth/login", {"email": email, "password": "oldpass123"})
check("old password rejected", login_old.get("ok") is False, login_old)

print("\n===== %d/%d PASS =====" % (sum(results), len(results)))
sys.exit(0 if all(results) else 1)
