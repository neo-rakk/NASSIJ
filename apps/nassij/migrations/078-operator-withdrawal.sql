-- Succession without handover: when no authorised holder can be reached, the former holder's access is withdrawn by
-- the same proposal and independent countersignature as the other acts of the server operator.
ALTER TABLE operator_request MODIFY kind ENUM('framework','mandate','takeover','withdrawal') NOT NULL;
