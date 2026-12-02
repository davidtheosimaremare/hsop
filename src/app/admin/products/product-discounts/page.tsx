import { Metadata } from "next";
import { getProductDiscountsWithProducts } from "@/app/actions/product-discounts";
import ProductDiscountsClient from "@/components/admin/ProductDiscountsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Diskon Produk (SKU) | Admin Panel",
    description: "Kelola promo dan diskon spesifik per SKU berdasarkan kondisi stok Ready Stock atau Indent.",
};

export default async function ProductDiscountsPage() {
    const initialItems = await getProductDiscountsWithProducts();

    return (
        <div className="space-y-6">
            <ProductDiscountsClient initialItems={initialItems} />
        </div>
    );
}
