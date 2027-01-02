import hashlib
import secrets

PBKDF2_ALGO = "pbkdf2_sha256"
PBKDF2_ITERATIONS = 600_000
LEGACY_PBKDF2_ITERATIONS = 100_000


def hash_password(password: str, *, iterations: int = PBKDF2_ITERATIONS) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
    return f"{PBKDF2_ALGO}${iterations}${salt}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash or not password:
        return False
    try:
        parts = stored_hash.split("$")
        if len(parts) == 4 and parts[0] == PBKDF2_ALGO:
            iterations = int(parts[1])
            salt = parts[2]
            expected_hex = parts[3]
            if iterations <= 0 or not salt or not expected_hex:
                return False
        elif len(parts) == 2:
            # Backward-compatible verification for legacy 100k-iteration hashes
            iterations = LEGACY_PBKDF2_ITERATIONS
            salt, expected_hex = parts
        else:
            return False
        digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
        return secrets.compare_digest(digest.hex(), expected_hex)
    except (ValueError, AttributeError):
        return False


def needs_rehash(stored_hash: str) -> bool:
    """Return True when a stored password hash uses fewer than PBKDF2_ITERATIONS."""
    if not stored_hash:
        return True
    parts = stored_hash.split("$")
    if len(parts) != 4 or parts[0] != PBKDF2_ALGO:
        return True
    try:
        return int(parts[1]) < PBKDF2_ITERATIONS
    except (ValueError, TypeError):
        return True


def is_legacy_plaintext(stored_hash: str, password: str) -> bool:
    """Legacy rows stored plaintext before hashing was introduced."""
    return bool(stored_hash) and stored_hash == password and "$" not in stored_hash
