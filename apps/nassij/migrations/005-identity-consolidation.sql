CREATE TABLE IF NOT EXISTS identity_recovery (
  account_id CHAR(36) NOT NULL PRIMARY KEY,
  invitation_digest BINARY(32) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT identity_recovery_credential FOREIGN KEY (account_id) REFERENCES identity_credential(account_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS family_request_representation (
  request_id CHAR(36) NOT NULL,
  family_id CHAR(36) NOT NULL,
  authority_id CHAR(36) NOT NULL,
  PRIMARY KEY (request_id, family_id),
  CONSTRAINT request_representation_request FOREIGN KEY (request_id) REFERENCES family_request(id),
  CONSTRAINT request_representation_family FOREIGN KEY (family_id) REFERENCES identity_family(id),
  CONSTRAINT request_representation_authority FOREIGN KEY (authority_id) REFERENCES family_authority(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS family_transition_authorization (
  transition_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  basis JSON NOT NULL,
  CONSTRAINT family_authorization_transition FOREIGN KEY (transition_id) REFERENCES family_transition(id)
) ENGINE=InnoDB;

ALTER TABLE family_authority MODIFY kind ENUM('represent','pay','consult') NOT NULL;

UPDATE family_authority AS authority
 JOIN (SELECT person_id, family_id, MAX(ended_at) AS departed_at
       FROM family_link WHERE ended_at IS NOT NULL GROUP BY person_id, family_id) AS departed
 ON departed.person_id=authority.person_id AND departed.family_id=authority.family_id
 SET authority.revoked_at=UTC_TIMESTAMP(3)
 WHERE authority.revoked_at IS NULL;
