-- The activity an entry or an expense belongs to, for analytic reading only: it changes no account and no balance.
ALTER TABLE finance_entry ADD COLUMN IF NOT EXISTS offer_id CHAR(36) NULL;
ALTER TABLE finance_expense ADD COLUMN IF NOT EXISTS offer_id CHAR(36) NULL;
