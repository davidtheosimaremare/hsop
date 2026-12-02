"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Zap } from "lucide-react";

export default function PromoFilter() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const isPromoActive =
        searchParams.get("promo") === "true" || Boolean(searchParams.get("promoTag"));

    const handleToggle = () => {
        const params = new URLSearchParams(searchParams.toString());
        if (!isPromoActive) {
            params.set("promo", "true");
        } else {
            params.delete("promo");
            params.delete("promoTag");
        }
        params.set("page", "1");
        router.push(`/pencarian?${params.toString()}`);
    };

    return (
        <button
            type="button"
            onClick={handleToggle}
            className={`h-9 px-3 rounded-xl text-xs font-bold border transition-all duration-200 flex items-center gap-1.5 shadow-xs outline-none select-none ${
                isPromoActive
                    ? "bg-gradient-to-r from-orange-50 to-red-50 text-red-600 border-red-200 shadow-red-100/20"
                    : "bg-white text-gray-600 border-gray-200 hover:bg-red-50/40 hover:border-red-200 hover:text-red-600"
            }`}
            title={
                isPromoActive
                    ? "Menampilkan produk Flash Sale & Promo (Klik untuk tampilkan semua)"
                    : "Klik untuk memfilter produk Flash Sale & Promo"
            }
        >
            <Zap
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    isPromoActive
                        ? "fill-orange-500 text-red-600 scale-110"
                        : "text-orange-500"
                }`}
            />
            <span>Flash Sale / Promo</span>
        </button>
    );
}
