#!/usr/bin/env bash
set -euo pipefail
umask 077

# Encrypted offsite PostgreSQL backup using pg_dump --format=custom + OpenSSL AES-256-CBC PBKDF2.
# Never prints secrets, passphrases, or DATABASE_URL.
#
# Required env:
#   DATABASE_URL
#   BACKUP_PASSPHRASE (or BACKUP_ENCRYPTION_KEY)
# Optional env:
#   BACKUP_DIR (default: ./backups)
#   BACKUP_GCS_BUCKET (e.g., gs://my-bucket/pocketfi-backups)

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL is required." >&2
  exit 1
fi

_SECRET="${BACKUP_PASSPHRASE:-${BACKUP_ENCRYPTION_KEY:-}}"
if [[ -z "${_SECRET}" ]]; then
  echo "ERROR: BACKUP_PASSPHRASE (or BACKUP_ENCRYPTION_KEY) is required." >&2
  exit 1
fi
export _POCKETFI_BACKUP_KEY="${_SECRET}"
unset _SECRET

for bin in pg_dump openssl; do
  if ! command -v "${bin}" >/dev/null 2>&1; then
    echo "ERROR: required command '${bin}' not found in PATH." >&2
    exit 1
  fi
done

BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "${BACKUP_DIR}"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BASE_NAME="pocketfi_${TIMESTAMP}.dump"
TMP_DUMP="$(mktemp "${BACKUP_DIR}/.tmp_${BASE_NAME}.XXXXXX")"
ENC_FILE="${BACKUP_DIR}/${BASE_NAME}.enc"
CHECKSUM_FILE="${ENC_FILE}.sha256"

cleanup() {
  rm -f "${TMP_DUMP}"
  unset _POCKETFI_BACKUP_KEY
}
trap cleanup EXIT INT TERM

echo "Starting pg_dump (custom format)..."
pg_dump --format=custom --no-owner --no-acl --file="${TMP_DUMP}" "${DATABASE_URL}"

echo "Encrypting backup with AES-256-CBC (PBKDF2)..."
openssl enc -aes-256-cbc -pbkdf2 -salt \
  -in "${TMP_DUMP}" \
  -out "${ENC_FILE}" \
  -pass env:_POCKETFI_BACKUP_KEY

if command -v sha256sum >/dev/null 2>&1; then
  (cd "${BACKUP_DIR}" && sha256sum "$(basename "${ENC_FILE}")") > "${CHECKSUM_FILE}"
elif command -v shasum >/dev/null 2>&1; then
  (cd "${BACKUP_DIR}" && shasum -a 256 "$(basename "${ENC_FILE}")") > "${CHECKSUM_FILE}"
else
  echo "ERROR: neither sha256sum nor shasum found in PATH." >&2
  exit 1
fi

echo "Backup written: ${ENC_FILE}"
echo "Checksum written: ${CHECKSUM_FILE}"

if [[ -n "${BACKUP_GCS_BUCKET:-}" ]]; then
  DEST="${BACKUP_GCS_BUCKET%/}"
  if command -v gcloud >/dev/null 2>&1; then
    echo "Uploading encrypted backup to GCS..."
    gcloud storage cp "${ENC_FILE}" "${CHECKSUM_FILE}" "${DEST}/"
  elif command -v gsutil >/dev/null 2>&1; then
    echo "Uploading encrypted backup to GCS..."
    gsutil cp "${ENC_FILE}" "${CHECKSUM_FILE}" "${DEST}/"
  else
    echo "ERROR: BACKUP_GCS_BUCKET is set, but neither gcloud nor gsutil is installed." >&2
    exit 1
  fi
  echo "GCS upload complete."
fi

echo "Backup completed successfully."
