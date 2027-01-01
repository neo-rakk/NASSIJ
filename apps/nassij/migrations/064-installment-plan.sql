-- A settlement plan splits what is still owed into dated parts. The debt keeps its amount; covered_before remembers
-- what had already been paid, so later payments fill the parts in order.
CREATE TABLE IF NOT EXISTS finance_installment (
  plan_id CHAR(36) NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  receivable_id CHAR(36) NOT NULL,
  due_on DATE NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  covered_before BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (plan_id, position),
  CONSTRAINT installment_receivable FOREIGN KEY (receivable_id) REFERENCES finance_receivable(id)
) ENGINE=InnoDB;
