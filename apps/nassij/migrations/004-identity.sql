ALTER TABLE account MODIFY role ENUM('technical-admin','individual') NOT NULL;
CREATE TABLE IF NOT EXISTS identity_person (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  CONSTRAINT identity_person_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS account_person (
  account_id CHAR(36) PRIMARY KEY,
  person_id CHAR(36) NOT NULL UNIQUE,
  CONSTRAINT account_person_account FOREIGN KEY (account_id) REFERENCES account(id),
  CONSTRAINT account_person_subject FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS identity_credential (
  account_id CHAR(36) PRIMARY KEY,
  invitation_digest BINARY(32) UNIQUE,
  invitation_until DATETIME(3),
  factor VARBINARY(160),
  last_step BIGINT,
  CONSTRAINT identity_credential_account FOREIGN KEY (account_id) REFERENCES account(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS identity_membership (
  id CHAR(36) PRIMARY KEY,
  person_id CHAR(36) NOT NULL,
  effective_from DATETIME(3) NOT NULL,
  ended_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  active_person VARCHAR(36) GENERATED ALWAYS AS (CASE WHEN ended_at IS NULL THEN RTRIM(person_id) ELSE NULL END) STORED UNIQUE,
  CONSTRAINT membership_subject FOREIGN KEY (person_id) REFERENCES identity_person(id),
  CHECK (ended_at IS NULL OR ended_at >= effective_from)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS identity_family (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  label VARCHAR(120) NOT NULL,
  CONSTRAINT identity_family_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS identity_grant (
  id CHAR(36) PRIMARY KEY,
  person_id CHAR(36) NOT NULL,
  kind ENUM('mandate','delegation') NOT NULL,
  function_label VARCHAR(100) NOT NULL,
  permission VARCHAR(40) NOT NULL,
  family_id CHAR(36),
  parent_id CHAR(36),
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  INDEX grant_person_permission (person_id,permission),
  CONSTRAINT grant_subject FOREIGN KEY (person_id) REFERENCES identity_person(id),
  CONSTRAINT grant_family FOREIGN KEY (family_id) REFERENCES identity_family(id),
  CONSTRAINT grant_parent FOREIGN KEY (parent_id) REFERENCES identity_grant(id),
  CHECK (ends_at > starts_at),
  CHECK ((kind='mandate' AND parent_id IS NULL) OR (kind='delegation' AND parent_id IS NOT NULL))
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS family_authority (
  id CHAR(36) PRIMARY KEY,
  person_id CHAR(36) NOT NULL,
  agent_id CHAR(36) NOT NULL,
  family_id CHAR(36) NOT NULL,
  kind ENUM('represent','pay') NOT NULL,
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  INDEX authority_lookup (agent_id,person_id,family_id),
  CONSTRAINT authority_subject FOREIGN KEY (person_id) REFERENCES identity_person(id),
  CONSTRAINT authority_agent FOREIGN KEY (agent_id) REFERENCES identity_person(id),
  CONSTRAINT authority_family FOREIGN KEY (family_id) REFERENCES identity_family(id),
  CHECK (ends_at > starts_at),
  CHECK (agent_id <> person_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS family_request (
  id CHAR(36) PRIMARY KEY,
  version SMALLINT UNSIGNED NOT NULL,
  person_id CHAR(36) NOT NULL,
  submitted_by CHAR(36) NOT NULL,
  from_family_id CHAR(36),
  from_link_id CHAR(36),
  to_family_id CHAR(36),
  state ENUM('submitted','needs-info','rejected','approved','applied') NOT NULL,
  submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reason_ref VARCHAR(120) NOT NULL,
  decided_by CHAR(36),
  decision_grant_id CHAR(36),
  decision_ref VARCHAR(120),
  decided_at DATETIME(3),
  effective_at DATETIME(3),
  applied_at DATETIME(3),
  INDEX request_person_state (person_id,state),
  CONSTRAINT family_request_subject FOREIGN KEY (person_id) REFERENCES identity_person(id),
  CONSTRAINT family_request_submitter FOREIGN KEY (submitted_by) REFERENCES identity_person(id),
  CONSTRAINT family_request_from FOREIGN KEY (from_family_id) REFERENCES identity_family(id),
  CONSTRAINT family_request_to FOREIGN KEY (to_family_id) REFERENCES identity_family(id),
  CONSTRAINT family_request_decider FOREIGN KEY (decided_by) REFERENCES identity_person(id),
  CONSTRAINT family_request_mandate FOREIGN KEY (decision_grant_id) REFERENCES identity_grant(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS family_link (
  id CHAR(36) PRIMARY KEY,
  person_id CHAR(36) NOT NULL,
  family_id CHAR(36) NOT NULL,
  request_id CHAR(36) NOT NULL UNIQUE,
  started_at DATETIME(3) NOT NULL,
  ended_at DATETIME(3),
  active_person VARCHAR(36) GENERATED ALWAYS AS (CASE WHEN ended_at IS NULL THEN RTRIM(person_id) ELSE NULL END) STORED UNIQUE,
  CONSTRAINT family_link_subject FOREIGN KEY (person_id) REFERENCES identity_person(id),
  CONSTRAINT family_link_family FOREIGN KEY (family_id) REFERENCES identity_family(id),
  CONSTRAINT family_link_request FOREIGN KEY (request_id) REFERENCES family_request(id),
  CHECK (ended_at IS NULL OR ended_at >= started_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS identity_event (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  account_id CHAR(36),
  action VARCHAR(60) NOT NULL,
  subject_id CHAR(36),
  authority_id CHAR(36),
  profile_code VARCHAR(40) NOT NULL,
  profile_version INT UNSIGNED NOT NULL,
  publication_sequence INT UNSIGNED,
  reference VARCHAR(120),
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT identity_event_account FOREIGN KEY (account_id) REFERENCES account(id),
  CONSTRAINT identity_event_profile FOREIGN KEY (profile_code,profile_version) REFERENCES profile_version(profile_code,version)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS family_transition (
  id BIGINT UNSIGNED NOT NULL PRIMARY KEY AUTO_INCREMENT,
  request_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  previous_state VARCHAR(20),
  next_state VARCHAR(20) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  effective_at DATETIME(3),
  authority_id CHAR(36),
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT family_transition_request FOREIGN KEY (request_id) REFERENCES family_request(id),
  CONSTRAINT family_transition_actor FOREIGN KEY (account_id) REFERENCES account(id),
  CONSTRAINT family_transition_authority FOREIGN KEY (authority_id) REFERENCES identity_grant(id)
) ENGINE=InnoDB;
