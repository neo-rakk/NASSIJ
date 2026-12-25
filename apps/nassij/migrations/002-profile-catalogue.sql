INSERT IGNORE INTO regulatory_profile VALUES
  ('association-commune','association','commune'),
  ('association-wilaya','association','wilaya'),
  ('association-inter-wilayas','association','inter-wilayas'),
  ('association-nationale','association','national'),
  ('csa-unisport','csa-unisport',NULL),
  ('csa-omnisports','csa-omnisports',NULL);
INSERT IGNORE INTO legal_source VALUES
  ('loi-12-06','Loi 12-06 relative aux associations','https://www.joradp.dz/FTP/JO-FRANCAIS/2012/F2012002.pdf'),
  ('decret-15-74','Décret exécutif 15-74 relatif aux clubs sportifs amateurs','https://www.joradp.dz/FTP/jo-francais/2015/F2015011.pdf');
INSERT IGNORE INTO profile_version
  SELECT code, 1, '2000-01-01', NULL, 'pending', NULL, '{"capabilities":[],"documents":[]}' FROM regulatory_profile;
INSERT IGNORE INTO profile_rule
  SELECT code, 1, 'installation-qualification', IF(nature='association','loi-12-06','decret-15-74'),
    IF(nature='association','art. 4, 6–8, 12','art. 3–4'), 'pending' FROM regulatory_profile;
