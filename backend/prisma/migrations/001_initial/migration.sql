-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('CUSTOMER', 'RESTAURANT', 'RIDER', 'ADMIN');

-- CreateEnum
CREATE TYPE "Status" AS ENUM ('PLACED', 'ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "Phase" AS ENUM ('PENDING', 'ASSIGNED', 'EXPIRED', 'CLOSED');

-- CreateTable
CREATE TABLE "Actor" (
    "id" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "demo" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Actor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "restaurant" TEXT NOT NULL,
    "rider" TEXT,
    "key" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "items" JSONB NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "pickupLat" DOUBLE PRECISION NOT NULL,
    "pickupLng" DOUBLE PRECISION NOT NULL,
    "paid" BOOLEAN NOT NULL DEFAULT false,
    "refundRequired" BOOLEAN NOT NULL DEFAULT false,
    "status" "Status" NOT NULL DEFAULT 'PLACED',
    "created" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changed" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatchAt" TIMESTAMP(3),

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Event" (
    "id" SERIAL NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Offer" (
    "id" TEXT NOT NULL,
    "rider" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "phase" "Phase" NOT NULL DEFAULT 'PENDING',
    "created" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Actor_demo_role_idx" ON "Actor"("demo", "role");

-- CreateIndex
CREATE INDEX "Order_restaurant_created_idx" ON "Order"("restaurant", "created");

-- CreateIndex
CREATE INDEX "Order_rider_status_idx" ON "Order"("rider", "status");

-- CreateIndex
CREATE INDEX "Order_status_dispatchAt_idx" ON "Order"("status", "dispatchAt");

-- CreateIndex
CREATE UNIQUE INDEX "Order_customer_key_key" ON "Order"("customer", "key");

-- CreateIndex
CREATE INDEX "Event_orderId_id_idx" ON "Event"("orderId", "id");

-- CreateIndex
CREATE INDEX "Offer_rider_phase_idx" ON "Offer"("rider", "phase");

-- CreateIndex
CREATE INDEX "Offer_orderId_created_idx" ON "Offer"("orderId", "created");

-- CreateIndex
CREATE INDEX "Offer_phase_expires_idx" ON "Offer"("phase", "expires");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_orderId_key" ON "Payment"("orderId");

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_rider_fkey" FOREIGN KEY ("rider") REFERENCES "Actor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX one_live_offer ON "Offer"("orderId") WHERE phase IN ('PENDING','ASSIGNED');
CREATE UNIQUE INDEX one_live_slot ON "Offer"(rider,slot) WHERE phase IN ('PENDING','ASSIGNED');
ALTER TABLE "Order" ADD CONSTRAINT positive_total CHECK(total > 0), ADD CONSTRAINT payment_gate CHECK(status IN ('PLACED','CANCELLED') OR paid);
ALTER TABLE "Actor" ADD CONSTRAINT positive_capacity CHECK(capacity > 0);
ALTER TABLE "Order" ADD FOREIGN KEY (customer) REFERENCES "Actor"(id), ADD FOREIGN KEY (restaurant) REFERENCES "Actor"(id), ADD FOREIGN KEY (rider) REFERENCES "Actor"(id);
