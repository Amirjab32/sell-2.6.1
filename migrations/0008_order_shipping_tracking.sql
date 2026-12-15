-- Add shipping tracking code column for order fulfillment
ALTER TABLE orders ADD COLUMN shipping_tracking_code TEXT DEFAULT '';
