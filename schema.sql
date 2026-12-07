CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  admin_number TEXT NOT NULL,
  sip_number TEXT NOT NULL,
  gateway_account_sid TEXT,
  gateway_auth_token TEXT,
  gateway_api_url TEXT,
  api_secret TEXT NOT NULL,
  is_active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS call_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  caller_number TEXT NOT NULL,
  target_number TEXT,
  status TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO settings (id, admin_number, sip_number, gateway_api_url, api_secret, is_active)
VALUES (1, '01700000000', '+8809649726846', 'https://api.twilio.com/2010-04-01', 'tr_secret_key_99', 1);
