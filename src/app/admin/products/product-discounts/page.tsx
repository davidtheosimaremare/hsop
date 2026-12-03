import { Metadata } from "next";
import { getProductDiscountsWithProducts } from "@/app/actions/product-discounts";
import { getCustomerPricingData } from "@/app/actions/customer-pricing";
import { getSiteSetting } from "@/app/actions/settings";
import ProductDiscountsClient from "@/components/admin/ProductDiscountsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Diskon Produk (SKU) | Admin Panel",
    description: "Kelola promo dan diskon spesifik per SKU berdasarkan kondisi stok Ready Stock atau Indent.",
};

export default async function ProductDiscountsPage() {
    const [initialItems, pricingData, hidePriceRules] = await Promise.all([
        getProductDiscountsWithProducts(),
        getCustomerPricingData(),
        getSiteSetting("hide_price_rules"),
    ]);

    return (
        <div className="space-y-6">
            <ProductDiscountsClient
                initialItems={initialItems}
                categoryMappings={pricingData.categoryMappings}
                discountRules={pricingData.discountRules}
                hidePriceRules={hidePriceRules as any}
            />
        </div>
    );
}
