CREATE TABLE IF NOT EXISTS slickpay_invoice (
  order_id CHAR(36) NOT NULL PRIMARY KEY,
  merchant_account CHAR(36) NOT NULL,
  invoice_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
  checkout_url VARCHAR(500) NULL,
  state ENUM('creating','ready','review','confirmed') NOT NULL DEFAULT 'creating',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT slickpay_order FOREIGN KEY (order_id) REFERENCES purchase_order(id)
) ENGINE=InnoDB;
