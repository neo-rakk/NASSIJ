-- A structure still being constituted has no registration reference: none is invented, and NULL keeps it in preparation.
ALTER TABLE administrative_identity MODIFY registration_ref VARCHAR(100) NULL;
