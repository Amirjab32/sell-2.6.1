-- Add optional password credentials to customers, OTP purpose tracking, and customer address book

ALTER TABLE customers ADD COLUMN password_hash TEXT DEFAULT NULL;
ALTER TABLE customers ADD COLUMN password_salt TEXT DEFAULT NULL;

ALTER TABLE customer_otps ADD COLUMN purpose TEXT DEFAULT 'login';

CREATE TABLE IF NOT EXISTS customer_addresses (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  recipient_name TEXT NOT NULL,
  recipient_phone TEXT NOT NULL,
  province TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  postal_code TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customer_addresses_customer_id
  ON customer_addresses(customer_id, is_default DESC, updated_at DESC);
