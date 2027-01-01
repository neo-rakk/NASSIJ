CREATE TABLE IF NOT EXISTS sport_exam_program (
  offer_id CHAR(36) PRIMARY KEY,
  discipline_id CHAR(36) NOT NULL,
  target_grade VARCHAR(80) NOT NULL,
  prior_grade VARCHAR(80),
  evidence_kinds JSON NOT NULL,
  exam_on DATE NOT NULL,
  authority VARCHAR(160) NOT NULL,
  competence_reference VARCHAR(120) NOT NULL,
  rule_reference VARCHAR(120) NOT NULL,
  recorded_by CHAR(36) NOT NULL,
  FOREIGN KEY (offer_id) REFERENCES activity_offer(id),
  FOREIGN KEY (discipline_id) REFERENCES sport_discipline(id),
  FOREIGN KEY (recorded_by) REFERENCES account(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS sport_exam_result (
  id CHAR(36) PRIMARY KEY,
  application_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  revision INT UNSIGNED NOT NULL,
  outcome ENUM('passed','failed','absent') NOT NULL,
  decided_on DATE NOT NULL,
  minutes_reference VARCHAR(120) NOT NULL,
  checks JSON NOT NULL,
  recorded_by CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  withdrawn_by CHAR(36),
  withdrawn_at DATETIME(3),
  withdrawal_reference VARCHAR(120),
  current_revision BOOLEAN GENERATED ALWAYS AS (CASE WHEN withdrawn_at IS NULL THEN 1 ELSE NULL END) STORED,
  UNIQUE (application_id,revision),
  UNIQUE (application_id,current_revision),
  CHECK ((withdrawn_by IS NULL AND withdrawn_at IS NULL AND withdrawal_reference IS NULL)
    OR (withdrawn_by IS NOT NULL AND withdrawn_at IS NOT NULL AND withdrawal_reference IS NOT NULL)),
  FOREIGN KEY (application_id) REFERENCES registration_application(id),
  FOREIGN KEY (person_id) REFERENCES identity_person(id),
  FOREIGN KEY (recorded_by) REFERENCES account(id),
  FOREIGN KEY (withdrawn_by) REFERENCES account(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS sport_exam_award (
  result_id CHAR(36) PRIMARY KEY,
  grade_id CHAR(36) NOT NULL UNIQUE,
  FOREIGN KEY (result_id) REFERENCES sport_exam_result(id),
  FOREIGN KEY (grade_id) REFERENCES activity_grade(id)
) ENGINE=InnoDB;
