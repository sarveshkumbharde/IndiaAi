-- Restore the actor references removed by the generated init migration.
ALTER TABLE "Order"
  ADD CONSTRAINT "Order_customer_fkey" FOREIGN KEY ("customer") REFERENCES "Actor"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT "Order_restaurant_fkey" FOREIGN KEY ("restaurant") REFERENCES "Actor"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT "Order_rider_fkey" FOREIGN KEY ("rider") REFERENCES "Actor"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
