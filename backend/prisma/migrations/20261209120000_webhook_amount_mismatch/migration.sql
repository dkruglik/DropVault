-- Additive: a signed event whose amount or currency differs from the order is recorded, never applied.
ALTER TABLE "webhook_deliveries" DROP CONSTRAINT ck_wd_outcome;
ALTER TABLE "webhook_deliveries"
  ADD CONSTRAINT ck_wd_outcome CHECK (outcome IN
    ('applied','duplicate','ignored_terminal','unknown_order','late_fulfilled','late_refunded','amount_mismatch'));
