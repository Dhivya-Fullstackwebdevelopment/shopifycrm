-- Trigram indexes make ILIKE '%term%' searches (order number, customer name/email, product name) index-assisted.
-- Requires the pg_trgm extension (available on Render, Railway, Supabase and standard Postgres).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "Order_orderNumber_trgm_idx" ON "Order" USING GIN ("orderNumber" gin_trgm_ops);
CREATE INDEX "Order_customerName_trgm_idx" ON "Order" USING GIN ("customerName" gin_trgm_ops);
CREATE INDEX "Order_customerEmail_trgm_idx" ON "Order" USING GIN ("customerEmail" gin_trgm_ops);
CREATE INDEX "OrderItem_productName_trgm_idx" ON "OrderItem" USING GIN ("productName" gin_trgm_ops);
