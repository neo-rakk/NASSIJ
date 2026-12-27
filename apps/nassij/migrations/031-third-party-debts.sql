-- Dettes envers des tiers : la liste de ce que l'organisation doit. Le registre ne passe aucune écriture : le solde
-- comptable vient de l'ouverture des comptes et le règlement suit le circuit des dépenses.
CREATE TABLE IF NOT EXISTS third_party_debt (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  creditor VARCHAR(160) NOT NULL,
  label VARCHAR(160) NOT NULL,
  -- Montant restant dû à la reprise, en centimes.
  amount BIGINT UNSIGNED NOT NULL,
  -- Date à laquelle la dette est née ; vide tant qu'elle n'est pas établie.
  incurred_on DATE,
  -- L'échéance d'origine reste, même dépassée ; vide tant qu'elle n'est pas établie.
  due_on DATE,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  closed_on DATE,
  closed_reference VARCHAR(120),
  closed_account CHAR(36),
  CONSTRAINT third_party_debt_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
