-- Additive: the back-office orders list pages by created_at DESC, id (page <= 1000, pageSize <= 100).
CREATE INDEX "ix_orders_created_at" ON "orders"("created_at" DESC, "id");
