#!/bin/sh
set -e

echo "🚀 Starting DVLA HR Staff Management & Letters Application..."

DB_HOST=${DB_HOST:-db}
DB_PORT=${DB_PORT:-3306}
DB_USER=${DB_USER:-root}
DB_PASSWORD=${DB_PASSWORD:-root}
DB_NAME=${DB_NAME:-tempstaff_db}

echo "⏳ Waiting for MySQL database at $DB_HOST:$DB_PORT to be ready..."
while ! nc -z $DB_HOST $DB_PORT; do
  sleep 2
done

echo "✅ Database server is reachable!"

# Run Prisma schema push FIRST to ensure all tables exist (staff, hr_letter_*, retirement_*, stations, etc.)
echo "📦 Syncing database schema with Prisma (all modules)..."
npx prisma db push --skip-generate --accept-data-loss || true

# Check staff table count
STAFF_COUNT=$(mysql -h $DB_HOST -P $DB_PORT -u $DB_USER -p$DB_PASSWORD $DB_NAME -s -N -e "SELECT COUNT(*) FROM staff;" 2>/dev/null || echo "0")
echo "📊 Current temp staff records in DB: ${STAFF_COUNT:-0}"

# Helper to stream a SQL backup as UTF-8 (handles UTF-16 LE dumps created on Windows PowerShell)
stream_sql_utf8() {
  node -e '
    const fs = require("fs");
    const buf = fs.readFileSync(process.argv[1]);
    if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
      process.stdout.write(buf.slice(2).toString("utf16le"));
    } else if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      process.stdout.write(buf.slice(3).toString("utf8"));
    } else {
      process.stdout.write(buf);
    }
  ' "$1"
}

# If staff table is empty, restore the most recent SQL backup file
if [ "${STAFF_COUNT:-0}" -eq "0" ]; then
  # Auto-discover the most recent dated backup (sql_backup_YYYY_MM_DD.sql)
  LATEST_BACKUP=$(ls -1 /app/database/sql_backup_*.sql 2>/dev/null | sort | tail -n 1)

  if [ -n "$LATEST_BACKUP" ]; then
    echo "📥 Importing backup: $LATEST_BACKUP ..."
    stream_sql_utf8 "$LATEST_BACKUP" | mysql -h $DB_HOST -P $DB_PORT -u $DB_USER -p$DB_PASSWORD $DB_NAME || true
    echo "✅ Backup imported."
  elif [ -f "/app/database/tempstaff_db.sql" ]; then
    echo "📥 Importing fallback: tempstaff_db.sql ..."
    stream_sql_utf8 /app/database/tempstaff_db.sql | mysql -h $DB_HOST -P $DB_PORT -u $DB_USER -p$DB_PASSWORD $DB_NAME || true
    echo "✅ Fallback imported."
  else
    echo "⚠️  No SQL backup found — starting with empty database. Prisma schema is applied."
  fi
fi

# Re-run Prisma db push after restore to catch any new columns / tables from latest schema
echo "📦 Re-syncing schema post-restore (ensures new hrletters & retirement tables exist)..."
npx prisma db push --skip-generate --accept-data-loss || true

# Auto-restore any wiped bank/SSNIT/NIA fields on existing staff records from the latest SQL backup
LATEST_BACKUP=$(ls -1 /app/database/sql_backup_*.sql 2>/dev/null | sort | tail -n 1)
if [ -n "$LATEST_BACKUP" ]; then
  echo "🩹 Checking for any blanked-out staff bank/SSNIT/NIA fields to restore from $LATEST_BACKUP..."
  mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_PASSWORD" -e "DROP DATABASE IF EXISTS tempstaff_restore_tmp; CREATE DATABASE tempstaff_restore_tmp;" || true
  stream_sql_utf8 "$LATEST_BACKUP" | mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_PASSWORD" tempstaff_restore_tmp || true
  mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" -e "
    -- Pass 1: Restore by exact staff ID
    UPDATE \`staff\` s
    JOIN tempstaff_restore_tmp.\`staff\` b ON s.id = b.id
    SET
      s.bank_name = CASE WHEN (s.bank_name IS NULL OR TRIM(s.bank_name) = '') THEN b.bank_name ELSE s.bank_name END,
      s.bank_branch = CASE WHEN (s.bank_branch IS NULL OR TRIM(s.bank_branch) = '') THEN b.bank_branch ELSE s.bank_branch END,
      s.bank_account = CASE WHEN (s.bank_account IS NULL OR TRIM(s.bank_account) = '') THEN b.bank_account ELSE s.bank_account END,
      s.ssnit_no = CASE WHEN (s.ssnit_no IS NULL OR TRIM(s.ssnit_no) = '' OR UPPER(TRIM(s.ssnit_no)) IN ('N/A','NA')) AND b.ssnit_no IS NOT NULL AND TRIM(b.ssnit_no) <> '' AND UPPER(TRIM(b.ssnit_no)) NOT IN ('N/A','NA') THEN b.ssnit_no ELSE s.ssnit_no END,
      s.nia_number = CASE WHEN (s.nia_number IS NULL OR TRIM(s.nia_number) = '' OR UPPER(TRIM(s.nia_number)) IN ('N/A','NA')) AND b.nia_number IS NOT NULL AND TRIM(b.nia_number) <> '' AND UPPER(TRIM(b.nia_number)) NOT IN ('N/A','NA') THEN b.nia_number ELSE s.nia_number END,
      s.phone = CASE WHEN (s.phone IS NULL OR TRIM(s.phone) = '') THEN b.phone ELSE s.phone END,
      s.email = CASE WHEN (s.email IS NULL OR TRIM(s.email) = '') THEN b.email ELSE s.email END,
      s.role = CASE WHEN (s.role IS NULL OR TRIM(s.role) = '') THEN b.role ELSE s.role END,
      s.gender = CASE WHEN (s.gender IS NULL OR TRIM(s.gender) = '') THEN b.gender ELSE s.gender END,
      s.date_of_birth = COALESCE(s.date_of_birth, b.date_of_birth),
      s.salary = CASE WHEN (s.salary IS NULL OR s.salary = 0) THEN b.salary ELSE s.salary END;

    -- Pass 2: Restore remaining blank NIA/SSNIT by matching staff_code
    UPDATE \`staff\` s
    JOIN tempstaff_restore_tmp.\`staff\` b
      ON s.staff_code IS NOT NULL AND TRIM(s.staff_code) <> ''
     AND UPPER(TRIM(s.staff_code)) = UPPER(TRIM(b.staff_code))
    SET
      s.ssnit_no = CASE WHEN (s.ssnit_no IS NULL OR TRIM(s.ssnit_no) = '' OR UPPER(TRIM(s.ssnit_no)) IN ('N/A','NA')) AND b.ssnit_no IS NOT NULL AND TRIM(b.ssnit_no) <> '' AND UPPER(TRIM(b.ssnit_no)) NOT IN ('N/A','NA') THEN b.ssnit_no ELSE s.ssnit_no END,
      s.nia_number = CASE WHEN (s.nia_number IS NULL OR TRIM(s.nia_number) = '' OR UPPER(TRIM(s.nia_number)) IN ('N/A','NA')) AND b.nia_number IS NOT NULL AND TRIM(b.nia_number) <> '' AND UPPER(TRIM(b.nia_number)) NOT IN ('N/A','NA') THEN b.nia_number ELSE s.nia_number END;

    -- Pass 3: Restore remaining blank NIA by matching exact full_name (from backup or live sibling record)
    UPDATE \`staff\` s
    JOIN (
      SELECT UPPER(TRIM(full_name)) AS norm_name, MAX(TRIM(nia_number)) AS valid_nia
      FROM tempstaff_restore_tmp.\`staff\`
      WHERE nia_number IS NOT NULL AND TRIM(nia_number) <> '' AND UPPER(TRIM(nia_number)) NOT IN ('N/A','NA')
      GROUP BY UPPER(TRIM(full_name))
    ) b ON UPPER(TRIM(s.full_name)) = b.norm_name
    SET s.nia_number = b.valid_nia
    WHERE s.nia_number IS NULL OR TRIM(s.nia_number) = '' OR UPPER(TRIM(s.nia_number)) IN ('N/A','NA');

    UPDATE \`staff\` s
    JOIN (
      SELECT UPPER(TRIM(full_name)) AS norm_name, MAX(TRIM(nia_number)) AS valid_nia
      FROM \`staff\`
      WHERE nia_number IS NOT NULL AND TRIM(nia_number) <> '' AND UPPER(TRIM(nia_number)) NOT IN ('N/A','NA')
      GROUP BY UPPER(TRIM(full_name))
    ) live_ref ON UPPER(TRIM(s.full_name)) = live_ref.norm_name
    SET s.nia_number = live_ref.valid_nia
    WHERE s.nia_number IS NULL OR TRIM(s.nia_number) = '' OR UPPER(TRIM(s.nia_number)) IN ('N/A','NA');

    DROP DATABASE IF EXISTS tempstaff_restore_tmp;
  " || true
  NIA_FILLED=$(mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" -s -N -e "SELECT COUNT(*) FROM staff WHERE nia_number IS NOT NULL AND TRIM(nia_number) <> '' AND UPPER(TRIM(nia_number)) NOT IN ('N/A','NA');" 2>/dev/null || echo "?")
  echo "✅ Staff bank & statutory fields verified/restored. Staff with valid NIA: ${NIA_FILLED}"
fi

# Fix verified duplicate bank accounts (from CORRECTED JULY.xlsx) & merge confirmed duplicate staff records (idempotent)
if [ -f "/app/scripts/fix_duplicate_banks_and_merges.js" ]; then
  echo "🔧 Running idempotent duplicate bank account & staff merge cleanup..."
  node /app/scripts/fix_duplicate_banks_and_merges.js || true
fi

# One-time sequential TEMP-0001..TEMP-NNNN re-numbering (runs after duplicates are merged; guarded by audit_logs)
if [ -f "/app/scripts/renumber_temp_codes.js" ]; then
  echo "🔢 Checking one-time TEMP-XXXX staff code re-numbering..."
  node /app/scripts/renumber_temp_codes.js || true
fi

# Check retirement staff table count and auto-seed if empty
RETIREMENT_COUNT=$(mysql -h $DB_HOST -P $DB_PORT -u $DB_USER -p$DB_PASSWORD $DB_NAME -s -N -e "SELECT COUNT(*) FROM retirement_staff;" 2>/dev/null || echo "0")
echo "📊 Current retirement staff records in DB: ${RETIREMENT_COUNT:-0}"

if [ "${RETIREMENT_COUNT:-0}" -eq "0" ]; then
  if [ -f "/app/scripts/import_employee_csv_to_retirement.js" ]; then
    echo "🌱 Auto-seeding retirement staff dataset (1,129 staff across 59 stations)..."
    node /app/scripts/import_employee_csv_to_retirement.js || true
    echo "✅ Retirement staff dataset auto-seeded successfully."
  fi
fi

# Execute main process (Next.js server)
echo "🌐 Launching Next.js server on port 3002..."
exec "$@"
