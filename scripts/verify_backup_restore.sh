#!/usr/bin/env bash
set -euo pipefail
umask 077

# Verify checksum, decrypt, and test pg_restore --list (and optional restore into disposable DB).
# Never prints secrets, passphrases, or database URLs.
#
# Usage:
#   ./scripts/verify_backup_restore.sh /path/to/pocketfi_TIMESTAMP.dump.enc
#
# Required env:
#   BACKUP_PASSPHRASE (or BACKUP_ENCRYPTION_KEY)
# Optional env:
#   VERIFY_DATABASE_URL (disposable Postgres DB to perform a real restore check)

ENC_FILE="${1:-${BACKUP_FILE:-}}"
if [[ -z "${ENC_FILE}" ]]; then
  echo "ERROR: provide encrypted backup file path as argument or BACKUP_FILE env var." >&2
  exit 1
fi

if [[ ! -f "${ENC_FILE}" ]]; then
  echo "ERROR: backup file not found: ${ENC_FILE}" >&2
  exit 1
fi

CHECKSUM_FILE="${ENC_FILE}.sha256"
if [[ ! -f "${CHECKSUM_FILE}" ]]; then
  echo "ERROR: checksum file not found: ${CHECKSUM_FILE}" >&2
  exit 1
fi

_SECRET="${BACKUP_PASSPHRASE:-${BACKUP_ENCRYPTION_KEY:-}}"
if [[ -z "${_SECRET}" ]]; then
  echo "ERROR: BACKUP_PASSPHRASE (or BACKUP_ENCRYPTION_KEY) is required." >&2
  exit 1
fi
export _POCKETFI_BACKUP_KEY="${_SECRET}"
unset _SECRET

for bin in openssl pg_restore; do
  if ! command -v "${bin}" >/dev/null 2>&1; then
    echo "ERROR: required command '${bin}' not found in PATH." >&2
    exit 1
  fi
done

TMP_DUMP="$(mktemp "${TMPDIR:-/tmp}/pocketfi_verify.XXXXXX")"
cleanup() {
  rm -f "${TMP_DUMP}"
  unset _POCKETFI_BACKUP_KEY
}
trap cleanup EXIT INT TERM

ENC_DIR="$(dirname "${ENC_FILE}")"
CHECKSUM_BASE="$(basename "${CHECKSUM_FILE}")"

echo "Verifying SHA-256 checksum..."
if command -v sha256sum >/dev/null 2>&1; then
  (cd "${ENC_DIR}" && sha256sum -c "${CHECKSUM_BASE}")
elif command -v shasum >/dev/null 2>&1; then
  (cd "${ENC_DIR}" && shasum -a 256 -c "${CHECKSUM_BASE}")
else
  echo "ERROR: neither sha256sum nor shasum found in PATH." >&2
  exit 1
fi

echo "Decrypting backup to temporary file..."
openssl enc -d -aes-256-cbc -pbkdf2 -salt \
  -in "${ENC_FILE}" \
  -out "${TMP_DUMP}" \
  -pass env:_POCKETFI_BACKUP_KEY

echo "Validating archive structure with pg_restore --list..."
ENTRY_COUNT="$(pg_restore --list "${TMP_DUMP}" | wc -l | tr -d ' ')"
if [[ "${ENTRY_COUNT}" -le 0 ]]; then
  echo "ERROR: pg_restore --list returned no entries." >&2
  exit 1
fi
echo "Archive list verified (${ENTRY_COUNT} lines)."

if [[ -n "${VERIFY_DATABASE_URL:-}" ]]; then
  echo "Restoring into disposable VERIFY_DATABASE_URL..."
  pg_restore --clean --if-exists --no-owner --no-acl \
    --dbname="${VERIFY_DATABASE_URL}" \
    "${TMP_DUMP}"
  echo "Test restore into disposable database succeeded."
fi

echo "Backup verification completed successfully."
