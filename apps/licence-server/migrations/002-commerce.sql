-- Commercial register: customers, orders, titles, one active installation per title and per domain, leases.
-- No member, family, document or accounting data of an association ever reaches these tables.
CREATE TABLE IF NOT EXISTS customer (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_name VARCHAR(200) NOT NULL,
  nature ENUM('association','csa-unisport','csa-omnisports') NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(200) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS customer_session (
  token_digest BINARY(32) NOT NULL PRIMARY KEY,
  customer_id CHAR(36) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  CONSTRAINT session_customer FOREIGN KEY (customer_id) REFERENCES customer(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS purchase_order (
  id CHAR(36) NOT NULL PRIMARY KEY,
  customer_id CHAR(36) NOT NULL,
  offer VARCHAR(20) NOT NULL,
  catalogue_version INT UNSIGNED NOT NULL,
  price_dzd INT UNSIGNED NOT NULL,
  terms_version VARCHAR(40) NOT NULL,
  state ENUM('pending-payment','fulfilled','cancelled') NOT NULL,
  payment_method VARCHAR(20) NULL,
  payment_reference VARCHAR(120) NULL,
  confirmed_by VARCHAR(120) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  fulfilled_at DATETIME(3) NULL,
  -- One payment proof settles one order.
  UNIQUE KEY payment_once (payment_method, payment_reference),
  CONSTRAINT order_customer FOREIGN KEY (customer_id) REFERENCES customer(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS title (
  id CHAR(36) NOT NULL PRIMARY KEY,
  customer_id CHAR(36) NOT NULL,
  order_id CHAR(36) NOT NULL UNIQUE,
  edition ENUM('essentiel','pro') NOT NULL,
  term ENUM('annual','perpetual') NOT NULL,
  software_version VARCHAR(20) NOT NULL,
  issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  valid_until DATETIME(3) NULL,
  revoked_at DATETIME(3) NULL,
  revocation_reason VARCHAR(300) NULL,
  key_digest BINARY(32) NULL UNIQUE,
  generation INT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT title_customer FOREIGN KEY (customer_id) REFERENCES customer(id),
  CONSTRAINT title_order FOREIGN KEY (order_id) REFERENCES purchase_order(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activation (
  id CHAR(36) NOT NULL PRIMARY KEY,
  title_id CHAR(36) NOT NULL,
  installation_id CHAR(36) NOT NULL,
  domain VARCHAR(253) NOT NULL,
  instance_jwk JSON NOT NULL,
  thumbprint CHAR(43) NOT NULL,
  challenge CHAR(43) NOT NULL,
  challenge_expires_at DATETIME(3) NOT NULL,
  state ENUM('pending','active','released') NOT NULL,
  generation INT UNSIGNED NULL,
  lease_until DATETIME(3) NULL,
  activated_at DATETIME(3) NULL,
  released_at DATETIME(3) NULL,
  release_reason VARCHAR(300) NULL,
  active_title VARCHAR(36) GENERATED ALWAYS AS (CASE WHEN state='active' THEN RTRIM(title_id) END) STORED UNIQUE,
  active_domain VARCHAR(253) GENERATED ALWAYS AS (CASE WHEN state='active' THEN domain END) STORED UNIQUE,
  CONSTRAINT activation_title FOREIGN KEY (title_id) REFERENCES title(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS request_nonce (
  jti CHAR(36) NOT NULL PRIMARY KEY,
  expires_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS commerce_event (
  id BIGINT UNSIGNED NOT NULL PRIMARY KEY AUTO_INCREMENT,
  subject_id CHAR(36) NOT NULL,
  action VARCHAR(40) NOT NULL,
  actor VARCHAR(120) NOT NULL,
  detail JSON NULL,
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX commerce_subject (subject_id, id)
) ENGINE=InnoDB;
