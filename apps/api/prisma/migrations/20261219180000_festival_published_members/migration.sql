CREATE TABLE "festival_published_members" (
    "campaignId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "productId" UUID NOT NULL,

    CONSTRAINT "festival_published_members_pkey" PRIMARY KEY ("campaignId", "revision", "productId"),
    CONSTRAINT "festival_published_members_campaignId_fkey" FOREIGN KEY ("campaignId")
      REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
