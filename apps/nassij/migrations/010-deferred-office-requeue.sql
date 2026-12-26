-- Mandates recorded ahead of their date before 009 carry scheduled grants that would open on their own.
-- Each one not yet in force joins the verification at its date of effect. Nothing is deleted or rebuilt, and every
-- statement can be run again after an interruption.

-- What was requested is read from the grants still due, or suspended with the office: a revoked one is not asked again.
UPDATE governance_office f SET f.effect_permissions=COALESCE((
  SELECT CONCAT('[', GROUP_CONCAT(DISTINCT CONCAT('{"permission":', JSON_QUOTE(g.permission), ',"organ":',
    IF(g.organ_id IS NULL, 'false', 'true'), '}') ORDER BY g.permission SEPARATOR ','), ']')
  FROM governance_office_grant l JOIN identity_grant g ON g.id=l.grant_id
  WHERE l.office_id=f.id AND (g.revoked_at IS NULL OR g.revoked_at>=f.access_suspended_at)), '[]'),
  f.effect_pending=TRUE
  WHERE f.effect_pending=FALSE AND f.effect_checked_at IS NULL AND f.ended_at IS NULL AND f.starts_at>UTC_TIMESTAMP(3);

INSERT INTO governance_evidence (organisation_id,subject_id,action,basis,reference)
  SELECT o.organisation_id, f.id, 'governance.office-effect-requeued', JSON_OBJECT('version', 1, 'migration', '010',
    'requested', JSON_COMPACT(f.effect_permissions), 'neutralisedGrants', (
      SELECT GROUP_CONCAT(g.id ORDER BY g.id) FROM governance_office_grant l
      JOIN identity_grant g ON g.id=l.grant_id OR g.parent_id=l.grant_id
      WHERE l.office_id=f.id AND g.revoked_at IS NULL)), f.reference
  FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id
  WHERE f.effect_pending=TRUE AND f.effect_checked_at IS NULL AND f.ended_at IS NULL
    AND EXISTS(SELECT 1 FROM governance_office_grant l WHERE l.office_id=f.id)
    AND NOT EXISTS(SELECT 1 FROM governance_evidence e WHERE e.subject_id=f.id
      AND e.action='governance.office-effect-requeued');

-- Scheduled grants, and anything delegated from them, are withdrawn. Their rows stay as history.
UPDATE identity_grant g JOIN governance_office_grant l ON l.grant_id=g.id OR l.grant_id=g.parent_id
  JOIN governance_office f ON f.id=l.office_id
  SET g.revoked_at=UTC_TIMESTAMP(3)
  WHERE f.effect_pending=TRUE AND f.effect_checked_at IS NULL AND g.revoked_at IS NULL;

-- Ambiguous history: a mandate recorded ahead of its date that started before this migration already holds its
-- rights, which were never verified on the day. They are left as they are and flagged for an explicit review.
INSERT INTO governance_evidence (organisation_id,subject_id,action,basis,reference)
  SELECT o.organisation_id, f.id, 'governance.office-effect-unverified', JSON_OBJECT('version', 1, 'migration', '010',
    'startsAt', f.starts_at, 'recordedAt', (SELECT MIN(i.occurred_at) FROM identity_event i
      WHERE i.subject_id=f.id AND i.action='governance.office-recorded')), f.reference
  FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id
  WHERE f.effect_pending=FALSE AND f.effect_checked_at IS NULL AND f.ended_at IS NULL AND f.ends_at>UTC_TIMESTAMP(3)
    AND f.starts_at<=UTC_TIMESTAMP(3)
    AND f.starts_at>(SELECT MIN(i.occurred_at) FROM identity_event i
      WHERE i.subject_id=f.id AND i.action='governance.office-recorded')
    AND NOT EXISTS(SELECT 1 FROM governance_evidence e WHERE e.subject_id=f.id
      AND e.action='governance.office-effect-unverified');
