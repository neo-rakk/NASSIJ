-- N2-15 — a mandate recorded ahead of its date that started without ever being verified on the day keeps its legal
-- existence, but opens nothing until a habilitated person examines it. Nothing is deleted, ended or rebuilt, and every
-- statement can be run again after an interruption.

-- What rests on such a mandate and waits for a human look. The mandate itself is listed with subject_type 'mandate'.
CREATE TABLE IF NOT EXISTS governance_dependency (
  office_id CHAR(36) NOT NULL,
  subject_type ENUM('mandate','office','resolution','act','family-transition') NOT NULL,
  subject_id VARCHAR(40) NOT NULL,
  detected_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finding ENUM('confirmed','contested') NULL,
  reviewed_at DATETIME(3) NULL,
  reviewed_account CHAR(36) NULL,
  reference VARCHAR(120) NULL,
  PRIMARY KEY (office_id, subject_type, subject_id),
  INDEX dependency_subject (subject_type, subject_id),
  CONSTRAINT dependency_office FOREIGN KEY (office_id) REFERENCES governance_office(id)
) ENGINE=InnoDB;

-- Deferred means recorded before its start. A mandate whose recording left no trace cannot be shown to be otherwise.
INSERT IGNORE INTO governance_dependency (office_id,subject_type,subject_id)
  SELECT f.id, 'mandate', f.id FROM governance_office f
  WHERE f.effect_checked_at IS NULL AND f.effect_pending=FALSE AND f.basis<>'existing' AND f.starts_at<=UTC_TIMESTAMP(3)
    AND (f.end_reason IS NULL OR f.end_reason<>'error')
    AND f.starts_at>COALESCE((SELECT MIN(i.occurred_at) FROM identity_event i
      WHERE i.subject_id=f.id AND i.action='governance.office-recorded'), '1000-01-01');

-- Designations taken by the holder of such a mandate, and those taken by their designees.
INSERT IGNORE INTO governance_dependency (office_id,subject_type,subject_id)
  WITH RECURSIVE chain (source, id) AS (
    SELECT d.office_id, f.id FROM governance_dependency d JOIN governance_office f ON f.decision_office_id=d.office_id
      WHERE d.subject_type='mandate' AND (f.end_reason IS NULL OR f.end_reason<>'error')
    UNION
    SELECT c.id, f.id FROM chain c JOIN governance_office f ON f.decision_office_id=c.id
      WHERE f.end_reason IS NULL OR f.end_reason<>'error')
  SELECT source, 'office', id FROM chain;

-- Casting votes given while chairing by virtue of such a mandate.
INSERT IGNORE INTO governance_dependency (office_id,subject_type,subject_id)
  SELECT f.id, 'resolution', r.id FROM governance_office f
  JOIN governance_organ o ON o.id=f.organ_id
  JOIN governance_elector e ON e.person_id=f.person_id AND e.attendance='present'
  JOIN governance_meeting m ON m.id=e.meeting_id
  JOIN governance_resolution r ON r.meeting_id=m.id AND r.casting_vote IS NOT NULL
  WHERE f.id IN (SELECT office_id FROM governance_dependency)
    AND JSON_VALUE(m.rules, '$.chair.organ')=o.code AND JSON_VALUE(m.rules, '$.chair.function')=f.function_code
    AND (m.organ_id=o.id OR o.code<>(SELECT x.code FROM governance_organ x WHERE x.id=m.organ_id))
    AND r.recorded_at>=f.starts_at AND r.recorded_at<=COALESCE(f.ended_at, f.ends_at);

-- Governance acts that relied on holding the mandate, or on a right it had issued or that was delegated from it.
INSERT IGNORE INTO governance_dependency (office_id,subject_type,subject_id)
  SELECT d.office_id, 'act', CAST(v.id AS CHAR) FROM (SELECT DISTINCT office_id FROM governance_dependency) d
  JOIN governance_evidence v ON JSON_SEARCH(v.basis, 'one', d.office_id, NULL, '$.offices') IS NOT NULL
    OR EXISTS(SELECT 1 FROM governance_office_grant l JOIN identity_grant g ON g.id=l.grant_id OR g.parent_id=l.grant_id
      WHERE l.office_id=d.office_id AND JSON_SEARCH(v.basis, 'one', g.id, NULL, '$.grants[*].id') IS NOT NULL);

-- Family decisions whose authority came from such a right.
INSERT IGNORE INTO governance_dependency (office_id,subject_type,subject_id)
  SELECT d.office_id, 'family-transition', CAST(a.transition_id AS CHAR)
  FROM (SELECT DISTINCT office_id FROM governance_dependency) d
  JOIN governance_office_grant l ON l.office_id=d.office_id
  JOIN identity_grant g ON g.id=l.grant_id OR g.parent_id=l.grant_id
  JOIN family_transition_authorization a ON JSON_SEARCH(a.basis, 'one', g.id, NULL, '$.grants[*].id') IS NOT NULL;

-- Mandates in force join the verification of their effect. What was requested is read from the grants still live, or
-- suspended with the office: a right revoked for its own reason is not asked again.
UPDATE governance_office f SET f.effect_permissions=COALESCE((
  SELECT CONCAT('[', GROUP_CONCAT(DISTINCT CONCAT('{"permission":', JSON_QUOTE(g.permission), ',"organ":',
    IF(g.organ_id IS NULL, 'false', 'true'), '}') ORDER BY g.permission SEPARATOR ','), ']')
  FROM governance_office_grant l JOIN identity_grant g ON g.id=l.grant_id
  WHERE l.office_id=f.id AND (g.revoked_at IS NULL OR g.revoked_at>=f.access_suspended_at)), '[]'),
  f.effect_pending=TRUE, f.effect_checked_at=NULL
  WHERE f.effect_pending=FALSE AND f.ended_at IS NULL AND f.ends_at>UTC_TIMESTAMP(3)
    AND f.id IN (SELECT subject_id FROM governance_dependency WHERE subject_type IN ('mandate','office'))
    AND NOT EXISTS(SELECT 1 FROM governance_evidence v WHERE v.subject_id=f.id
      AND v.action='governance.office-effect-neutralised');

INSERT INTO governance_evidence (organisation_id,subject_id,action,basis,reference)
  SELECT o.organisation_id, f.id, 'governance.office-effect-neutralised', JSON_OBJECT('version', 1, 'migration', '011',
    'requested', JSON_COMPACT(f.effect_permissions), 'neutralisedGrants', (
      SELECT GROUP_CONCAT(g.id ORDER BY g.id) FROM governance_office_grant l
      JOIN identity_grant g ON g.id=l.grant_id OR g.parent_id=l.grant_id
      WHERE l.office_id=f.id AND g.revoked_at IS NULL)), f.reference
  FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id
  WHERE f.effect_pending=TRUE AND f.effect_checked_at IS NULL AND f.ended_at IS NULL
    AND f.id IN (SELECT subject_id FROM governance_dependency WHERE subject_type IN ('mandate','office'))
    AND NOT EXISTS(SELECT 1 FROM governance_evidence v WHERE v.subject_id=f.id
      AND v.action='governance.office-effect-neutralised');

-- Sessions of the holders and of their delegates are closed.
DELETE s FROM session s JOIN account_person p ON p.account_id=s.account_id
  WHERE p.person_id IN (
    SELECT g.person_id FROM governance_office f
    JOIN governance_office_grant l ON l.office_id=f.id
    JOIN identity_grant g ON g.id=l.grant_id OR g.parent_id=l.grant_id
    WHERE f.effect_pending=TRUE AND f.effect_checked_at IS NULL AND g.revoked_at IS NULL);

-- Direct and delegated grants are withdrawn. Their rows stay as history; rights held otherwise are untouched.
UPDATE identity_grant g JOIN governance_office_grant l ON l.grant_id=g.id OR l.grant_id=g.parent_id
  JOIN governance_office f ON f.id=l.office_id
  SET g.revoked_at=UTC_TIMESTAMP(3)
  WHERE f.effect_pending=TRUE AND f.effect_checked_at IS NULL AND g.revoked_at IS NULL;
