-- Decisions made by the publisher on documentary evidence. No change to issued titles or active leases.
CREATE TABLE IF NOT EXISTS confirmed_sport_club (
  registration_key BINARY(32) NOT NULL PRIMARY KEY,
  customer_id CHAR(36) NOT NULL,
  nature ENUM('csa-unisport','csa-omnisports') NOT NULL,
  confirmed_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  cleared_at DATETIME(3) NULL,
  INDEX confirmed_sport_club_customer (customer_id),
  CONSTRAINT confirmed_sport_club_owner FOREIGN KEY (customer_id) REFERENCES customer (id)
) ENGINE=InnoDB;
