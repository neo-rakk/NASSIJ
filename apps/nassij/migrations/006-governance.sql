CREATE TABLE IF NOT EXISTS governance_framework (
  organisation_id CHAR(36) NOT NULL,
  version INT UNSIGNED NOT NULL,
  reference VARCHAR(120) NOT NULL,
  effective_from DATE NOT NULL,
  rules JSON NOT NULL,
  digest CHAR(64) NOT NULL,
  profile_code VARCHAR(40) NOT NULL,
  profile_version INT UNSIGNED NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organisation_id, version),
  CONSTRAINT framework_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_organ (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,
  label VARCHAR(120) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reference VARCHAR(120) NOT NULL,
  UNIQUE (organisation_id, code, label),
  CONSTRAINT organ_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_member (
  id CHAR(36) PRIMARY KEY,
  organ_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  category VARCHAR(40) NOT NULL,
  voting BOOLEAN NOT NULL,
  starts_at DATETIME(3) NOT NULL,
  ended_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  end_reference VARCHAR(120),
  active_key VARCHAR(73) GENERATED ALWAYS AS (CASE WHEN ended_at IS NULL THEN CONCAT(RTRIM(organ_id), ':', RTRIM(person_id)) ELSE NULL END) STORED UNIQUE,
  CONSTRAINT member_organ FOREIGN KEY (organ_id) REFERENCES governance_organ(id),
  CONSTRAINT member_person FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_office (
  id CHAR(36) PRIMARY KEY,
  organ_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  function_code VARCHAR(40) NOT NULL,
  basis ENUM('existing','election','designation','interim','replacement') NOT NULL,
  framework_version INT UNSIGNED NOT NULL,
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  ended_at DATETIME(3),
  end_reason ENUM('term','resignation','revocation','vacancy','error'),
  replaces_id CHAR(36),
  resolution_id CHAR(36),
  reference VARCHAR(120) NOT NULL,
  end_reference VARCHAR(120),
  CONSTRAINT office_organ FOREIGN KEY (organ_id) REFERENCES governance_organ(id),
  CONSTRAINT office_person FOREIGN KEY (person_id) REFERENCES identity_person(id),
  CONSTRAINT office_replaced FOREIGN KEY (replaces_id) REFERENCES governance_office(id),
  CHECK (ends_at > starts_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_office_grant (
  office_id CHAR(36) NOT NULL,
  grant_id CHAR(36) NOT NULL,
  PRIMARY KEY (office_id, grant_id),
  CONSTRAINT office_grant_office FOREIGN KEY (office_id) REFERENCES governance_office(id),
  CONSTRAINT office_grant_grant FOREIGN KEY (grant_id) REFERENCES identity_grant(id)
) ENGINE=InnoDB;
ALTER TABLE identity_grant ADD COLUMN IF NOT EXISTS organ_id CHAR(36) NULL;
CREATE TABLE IF NOT EXISTS governance_meeting (
  id CHAR(36) PRIMARY KEY,
  organ_id CHAR(36) NOT NULL,
  framework_version INT UNSIGNED NOT NULL,
  kind ENUM('ordinary','extraordinary') NOT NULL,
  previous_id CHAR(36) UNIQUE,
  scheduled_at DATETIME(3) NOT NULL,
  place VARCHAR(200) NOT NULL,
  agenda JSON NOT NULL,
  rules JSON NOT NULL,
  state ENUM('draft','convened','open','closed','cancelled') NOT NULL,
  quorum_met BOOLEAN,
  convened_at DATETIME(3),
  opened_at DATETIME(3),
  closed_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  INDEX meeting_organ (organ_id, scheduled_at),
  CONSTRAINT meeting_organ_fk FOREIGN KEY (organ_id) REFERENCES governance_organ(id),
  CONSTRAINT meeting_previous FOREIGN KEY (previous_id) REFERENCES governance_meeting(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_elector (
  meeting_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  category VARCHAR(40) NOT NULL,
  voting BOOLEAN NOT NULL,
  notice_at DATETIME(3),
  notice_channel ENUM('hand','post','email','posting','other'),
  notice_ref VARCHAR(120),
  acknowledged_at DATETIME(3),
  attendance ENUM('present','proxy','absent'),
  proxy_holder CHAR(36),
  attendance_ref VARCHAR(120),
  PRIMARY KEY (meeting_id, person_id),
  CONSTRAINT elector_meeting FOREIGN KEY (meeting_id) REFERENCES governance_meeting(id),
  CONSTRAINT elector_person FOREIGN KEY (person_id) REFERENCES identity_person(id),
  CONSTRAINT elector_holder FOREIGN KEY (proxy_holder) REFERENCES identity_person(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_resolution (
  id CHAR(36) PRIMARY KEY,
  meeting_id CHAR(36) NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  text VARCHAR(2000) NOT NULL,
  method ENUM('open','secret') NOT NULL,
  votes_for INT UNSIGNED NOT NULL,
  votes_against INT UNSIGNED NOT NULL,
  abstentions INT UNSIGNED NOT NULL,
  casting_vote ENUM('for','against'),
  function_code VARCHAR(81),
  tallies JSON,
  elected JSON,
  outcome ENUM('adopted','rejected','inconclusive') NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (meeting_id, position),
  CONSTRAINT resolution_meeting FOREIGN KEY (meeting_id) REFERENCES governance_meeting(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_minutes (
  meeting_id CHAR(36) NOT NULL,
  version INT UNSIGNED NOT NULL,
  body TEXT NOT NULL,
  state ENUM('draft','approved') NOT NULL,
  digest CHAR(64),
  author_account CHAR(36) NOT NULL,
  approver_account CHAR(36),
  approved_at DATETIME(3),
  PRIMARY KEY (meeting_id, version),
  CONSTRAINT minutes_meeting FOREIGN KEY (meeting_id) REFERENCES governance_meeting(id),
  CONSTRAINT minutes_author FOREIGN KEY (author_account) REFERENCES account(id),
  CONSTRAINT minutes_approver FOREIGN KEY (approver_account) REFERENCES account(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_obligation (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  rule_code VARCHAR(40) NOT NULL,
  trigger_type VARCHAR(30) NOT NULL,
  trigger_id CHAR(36) NOT NULL,
  title JSON NOT NULL,
  source JSON NOT NULL,
  organ_code VARCHAR(40) NOT NULL,
  function_code VARCHAR(40) NOT NULL,
  due_at DATETIME(3) NOT NULL,
  evidence_expected VARCHAR(300) NOT NULL,
  state ENUM('pending','done') NOT NULL DEFAULT 'pending',
  evidence_ref VARCHAR(120),
  completed_account CHAR(36),
  completed_at DATETIME(3),
  UNIQUE (rule_code, trigger_type, trigger_id),
  CONSTRAINT obligation_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT obligation_account FOREIGN KEY (completed_account) REFERENCES account(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_handover (
  office_id CHAR(36) PRIMARY KEY,
  items VARCHAR(4000) NOT NULL,
  prepared_account CHAR(36),
  prepared_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  incoming_office_id CHAR(36),
  received_account CHAR(36),
  received_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT handover_office FOREIGN KEY (office_id) REFERENCES governance_office(id),
  CONSTRAINT handover_incoming FOREIGN KEY (incoming_office_id) REFERENCES governance_office(id)
) ENGINE=InnoDB;
