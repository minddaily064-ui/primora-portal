"""Mint the Supabase anon (public) API key from the project's JWT secret. Prints the key."""
import base64, hashlib, hmac, json, os, time
b = lambda d: base64.urlsafe_b64encode(d).rstrip(b"=").decode()
h = b(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
now = int(time.time())
p = b(json.dumps({"iss": "supabase", "ref": os.environ.get("PROJECT_REF", ""), "role": "anon", "iat": now, "exp": now + 10 * 365 * 86400},
                 separators=(",", ":")).encode())
s = b(hmac.new(os.environ["SECRET"].encode(), f"{h}.{p}".encode(), hashlib.sha256).digest())
print(f"{h}.{p}.{s}")
