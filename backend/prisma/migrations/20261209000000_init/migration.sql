-- CreateTable
CREATE TABLE "games" (
    "id" SERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "games_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "players" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "handle" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" TEXT NOT NULL,

    CONSTRAINT "players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "token_hash" TEXT NOT NULL,
    "player_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("token_hash")
);

-- CreateTable
CREATE TABLE "offers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "game_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "price_minor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "stock_type" TEXT NOT NULL,
    "total_units" INTEGER NOT NULL,
    "per_player_limit" INTEGER NOT NULL,
    "opens_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "paused_at" TIMESTAMPTZ(6),
    "created_by" UUID,

    CONSTRAINT "offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offer_stock" (
    "offer_id" UUID NOT NULL,
    "total_units" INTEGER NOT NULL,
    "available" INTEGER NOT NULL,
    "reserved" INTEGER NOT NULL,
    "sold" INTEGER NOT NULL,

    CONSTRAINT "offer_stock_pkey" PRIMARY KEY ("offer_id")
);

-- CreateTable
CREATE TABLE "units" (
    "id" SERIAL NOT NULL,
    "offer_id" UUID NOT NULL,
    "serial" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'free',
    "reservation_id" UUID,
    "order_id" UUID,

    CONSTRAINT "units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_offer_quota" (
    "player_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,

    CONSTRAINT "player_offer_quota_pkey" PRIMARY KEY ("player_id","offer_id")
);

-- CreateTable
CREATE TABLE "reservations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "offer_id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "beneficiary_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "released_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reservation_id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "beneficiary_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_minor" BIGINT NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "status" TEXT NOT NULL,
    "payment_status" TEXT NOT NULL,
    "provider_session_id" TEXT,
    "refund_reason" TEXT,
    "serials" INTEGER[],
    "refund_attempts" INTEGER NOT NULL DEFAULT 0,
    "next_refund_at" TIMESTAMPTZ(6),
    "paid_at" TIMESTAMPTZ(6),
    "confirmed_at" TIMESTAMPTZ(6),
    "refunded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipts" (
    "id" TEXT NOT NULL,
    "order_id" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" SERIAL NOT NULL,
    "provider_event_id" TEXT NOT NULL,
    "order_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "first_received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" TEXT,
    "payload" JSONB NOT NULL,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "id" SERIAL NOT NULL,
    "provider_event_id" TEXT NOT NULL,
    "order_id" UUID,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" TEXT NOT NULL,

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gift_claims" (
    "id" SERIAL NOT NULL,
    "order_id" UUID NOT NULL,
    "recipient_id" UUID NOT NULL,
    "token_hash" TEXT,
    "expires_at" TIMESTAMPTZ(6),
    "claimed_at" TIMESTAMPTZ(6),
    "email_status" TEXT NOT NULL DEFAULT 'pending',
    "email_attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "gift_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" SERIAL NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "details" JSONB,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "games_slug_key" ON "games"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "players_handle_key" ON "players"("handle");

-- CreateIndex
CREATE UNIQUE INDEX "players_email_key" ON "players"("email");

-- CreateIndex
CREATE INDEX "ix_sessions_expires_at" ON "sessions"("expires_at");

-- CreateIndex
CREATE INDEX "ix_sessions_player_id" ON "sessions"("player_id");

-- CreateIndex
CREATE INDEX "ix_offers_game_id" ON "offers"("game_id");

-- CreateIndex
CREATE INDEX "ix_offers_opens_at" ON "offers"("opens_at");

-- CreateIndex
CREATE INDEX "ix_offers_category" ON "offers"("category");

-- CreateIndex
CREATE INDEX "ix_units_reservation_id" ON "units"("reservation_id");

-- CreateIndex
CREATE INDEX "ix_units_order_id" ON "units"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_units_offer_serial" ON "units"("offer_id", "serial");

-- CreateIndex
CREATE INDEX "ix_res_beneficiary_offer_status" ON "reservations"("beneficiary_id", "offer_id", "status");

-- CreateIndex
CREATE INDEX "ix_res_offer_id" ON "reservations"("offer_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_orders_reservation_id" ON "orders"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_orders_provider_session_id" ON "orders"("provider_session_id");

-- CreateIndex
CREATE INDEX "ix_orders_beneficiary_status" ON "orders"("beneficiary_id", "status");

-- CreateIndex
CREATE INDEX "ix_orders_buyer_id" ON "orders"("buyer_id");

-- CreateIndex
CREATE INDEX "ix_orders_offer_status" ON "orders"("offer_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "uq_receipts_order_id" ON "receipts"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_wh_provider_event_id" ON "webhook_events"("provider_event_id");

-- CreateIndex
CREATE INDEX "ix_wh_events_order_id" ON "webhook_events"("order_id");

-- CreateIndex
CREATE INDEX "ix_wh_deliveries_order_received" ON "webhook_deliveries"("order_id", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "uq_gift_order_id" ON "gift_claims"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_gift_token_hash" ON "gift_claims"("token_hash");

-- CreateIndex
CREATE INDEX "ix_gift_recipient_id" ON "gift_claims"("recipient_id");

-- CreateIndex
CREATE INDEX "ix_audit_at" ON "audit_log"("at");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer_stock" ADD CONSTRAINT "offer_stock_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "units" ADD CONSTRAINT "units_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "units" ADD CONSTRAINT "units_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "units" ADD CONSTRAINT "units_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_offer_quota" ADD CONSTRAINT "player_offer_quota_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_offer_quota" ADD CONSTRAINT "player_offer_quota_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_beneficiary_id_fkey" FOREIGN KEY ("beneficiary_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_beneficiary_id_fkey" FOREIGN KEY ("beneficiary_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_claims" ADD CONSTRAINT "gift_claims_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_claims" ADD CONSTRAINT "gift_claims_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written SQL: extension, CHECK constraints, partial and trigram indexes (plan section 5).
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE "players"
  ADD CONSTRAINT ck_players_role CHECK (role IN ('player','admin'));

ALTER TABLE "offers"
  ADD CONSTRAINT ck_offers_category CHECK (category IN ('currency_pack','skin','bundle','battle_pass')),
  ADD CONSTRAINT ck_offers_stock_type CHECK (stock_type IN ('pooled','numbered')),
  ADD CONSTRAINT ck_offers_price CHECK (price_minor > 0),
  ADD CONSTRAINT ck_offers_limit CHECK (per_player_limit >= 1),
  ADD CONSTRAINT ck_offers_window CHECK (ends_at > opens_at),
  ADD CONSTRAINT ck_offers_total CHECK (total_units BETWEEN 1 AND 100000),
  ADD CONSTRAINT ck_offers_numbered_total CHECK (stock_type = 'pooled' OR total_units <= 1000);

CREATE INDEX ix_offers_title_trgm ON "offers" USING GIN (title gin_trgm_ops);

ALTER TABLE "offer_stock"
  ADD CONSTRAINT ck_stock_nonneg CHECK (available >= 0 AND reserved >= 0 AND sold >= 0),
  ADD CONSTRAINT ck_stock_sum CHECK (available + reserved + sold = total_units);

ALTER TABLE "units"
  ADD CONSTRAINT ck_units_status CHECK (status IN ('free','reserved','sold')),
  ADD CONSTRAINT ck_units_link CHECK (
    (status = 'free' AND reservation_id IS NULL AND order_id IS NULL)
    OR (status = 'reserved' AND reservation_id IS NOT NULL AND order_id IS NULL)
    OR (status = 'sold' AND order_id IS NOT NULL)
  );

CREATE INDEX ix_units_free ON "units" (offer_id, serial) WHERE status = 'free';

ALTER TABLE "reservations"
  ADD CONSTRAINT ck_res_status CHECK (status IN ('active','confirmed','expired','released')),
  ADD CONSTRAINT ck_res_qty CHECK (quantity BETWEEN 1 AND 10);

CREATE INDEX ix_res_active_expiry ON "reservations" (expires_at) WHERE status = 'active';

ALTER TABLE "orders"
  ADD CONSTRAINT ck_orders_status CHECK (status IN
    ('pending_payment','confirmed','failed','refund_pending','refunded','refund_failed')),
  ADD CONSTRAINT ck_orders_pay CHECK (payment_status IN ('pending','succeeded','failed','refunded')),
  ADD CONSTRAINT ck_orders_amount CHECK (amount_minor = unit_price_minor * quantity),
  ADD CONSTRAINT ck_orders_state CHECK ((status, payment_status) IN (
    ('pending_payment','pending'), ('failed','failed'), ('confirmed','succeeded'),
    ('refund_pending','succeeded'), ('refund_failed','succeeded'), ('refunded','refunded')
  )),
  ADD CONSTRAINT ck_orders_refund_due CHECK ((status = 'refund_pending') = (next_refund_at IS NOT NULL)),
  ADD CONSTRAINT ck_orders_paid CHECK ((payment_status IN ('succeeded','refunded')) = (paid_at IS NOT NULL)),
  ADD CONSTRAINT ck_orders_refund_reason_set CHECK (
    (status IN ('refund_pending','refund_failed','refunded')) = (refund_reason IS NOT NULL)
  ),
  ADD CONSTRAINT ck_orders_refund_reason_val CHECK (
    refund_reason IS NULL OR refund_reason IN ('late_sold_out','late_ended','late_limit','admin')
  );

CREATE INDEX ix_orders_refund_due ON "orders" (next_refund_at) WHERE status = 'refund_pending';

ALTER TABLE "webhook_events"
  ADD CONSTRAINT ck_wh_outcome CHECK (
    outcome IN ('applied','ignored_terminal','late_fulfilled','late_refunded')
  );

ALTER TABLE "webhook_deliveries"
  ADD CONSTRAINT ck_wd_outcome CHECK (outcome IN
    ('applied','duplicate','ignored_terminal','unknown_order','late_fulfilled','late_refunded'));

ALTER TABLE "gift_claims"
  ADD CONSTRAINT ck_gift_email CHECK (email_status IN ('pending','sent','dead'));

CREATE INDEX ix_gift_email_due ON "gift_claims" (next_attempt_at) WHERE email_status = 'pending';
