ALTER TABLE "growth_funnel_events"
    ADD COLUMN "gift" JSONB,
    ADD COLUMN "occurredAt" TIMESTAMPTZ(3);
ALTER TABLE "orders" ADD COLUMN "giftFinderVisitId" UUID;

ALTER TABLE "growth_funnel_events"
    DROP CONSTRAINT "growth_funnel_events_stage_check",
    ADD CONSTRAINT "growth_funnel_events_stage_check" CHECK (
        "stage" IN (
            'view_item_list', 'select_item', 'view_item', 'add_to_cart', 'begin_checkout',
            'gift_entry_view', 'gift_entry_click', 'gift_entry', 'gift_start', 'gift_step_view',
            'gift_step_done', 'gift_results', 'gift_edit'
        )
    );

CREATE INDEX "growth_funnel_events_visitId_recordedAt_idx" ON "growth_funnel_events"("visitId", "recordedAt");
CREATE INDEX "orders_giftFinderVisitId_createdAt_idx" ON "orders"("giftFinderVisitId", "createdAt");
