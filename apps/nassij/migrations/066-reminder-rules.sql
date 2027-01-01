-- ED-038: reminder runs a person has decided once and the scheduled task carries out.
CREATE TABLE IF NOT EXISTS finance_reminder_rule (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  min_days_late SMALLINT UNSIGNED NOT NULL,
  kind VARCHAR(40) NULL,
  repeat_days SMALLINT UNSIGNED NOT NULL,
  max_reminders TINYINT UNSIGNED NOT NULL,
  mail TINYINT(1) NOT NULL,
  note VARCHAR(300) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  stopped_at DATETIME(3) NULL,
  last_run_on DATE NULL
) ENGINE=InnoDB;
