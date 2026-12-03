"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Zap, ChevronRight, Plus, Check, Clock, CalendarClock } from "lucide-react";
import { useCart } from "@/lib/useCart";
import { usePricing } from "@/lib/PricingContext";
import { getProductSlug, cn } from "@/lib/utils";
import PromoBadge, { VipBadge, formatPromoDateId, getPromoTagTheme } from "@/components/public/PromoBadge";

export interface FlashSaleProductItem {
    id: string | number;
    name: string;
    sku: string;
    brand: string | null;
    price: number;
    image: string | null;
    availableToSell: number;
    category?: string | null;
}

interface FlashSaleSectionProps {
    products: FlashSaleProductItem[];
    totalCount: number;
    nearestEndDate?: string | null;
}

export default function FlashSaleSection({
    products,
    totalCount,
    nearestEndDate,
}: FlashSaleSectionProps) {
    const { addItem } = useCart();
    const { getPriceInfo } = usePricing();
    const [addedMap, setAddedMap] = useState<Record<string, boolean>>({});
    const [selectedTag, setSelectedTag] = useState<string>("ALL");

    const enrichedProducts = useMemo(() => {
        return products
            .map((product) => {
                const priceInfo = getPriceInfo(
                    product.price,
                    product.category || null,
                    product.availableToSell,
                    product.brand || null,
                    true,
                    product.sku,
                    product.name
                );
                const promoRule = priceInfo.productDiscountRule || priceInfo.matchedProductDiscountRule || null;
                const promoLabel = (priceInfo.productDiscountLabel || promoRule?.badgeLabel || "Promo").trim() || "Promo";
                return { product, priceInfo, promoRule, promoLabel };
            })
            .filter(
                ({ priceInfo, promoRule }) =>
                    !priceInfo.isHidden &&
                    (priceInfo.isProductDiscount || !!promoRule) &&
                    priceInfo.hasDiscount
            );
    }, [products, getPriceInfo]);

    const uniqueTags = useMemo(() => {
        const seen = new Map<string, string>();
        for (const { promoLabel } of enrichedProducts) {
            const key = promoLabel.toLowerCase();
            if (!seen.has(key)) {
                seen.set(key, promoLabel);
            }
        }
        return Array.from(seen.values()).sort((a, b) => {
            const aFlash = a.toLowerCase().includes("flash") ? 0 : 1;
            const bFlash = b.toLowerCase().includes("flash") ? 0 : 1;
            if (aFlash !== bFlash) return aFlash - bFlash;
            return a.localeCompare(b);
        });
    }, [enrichedProducts]);

    const visibleItems = useMemo(() => {
        const filtered =
            selectedTag === "ALL"
                ? enrichedProducts
                : enrichedProducts.filter(
                      ({ promoLabel }) => promoLabel.toLowerCase() === selectedTag.toLowerCase()
                  );
        return filtered.slice(0, 12);
    }, [enrichedProducts, selectedTag]);

    const displayTotalCount = totalCount > products.length ? totalCount : enrichedProducts.length;

    if (enrichedProducts.length === 0) {
        return null;
    }

    const hasFlashSale = uniqueTags.some((t) => t.toLowerCase().includes("flash"));
    const primaryTitle = hasFlashSale
        ? uniqueTags.length > 1
            ? "Flash Sale & Promo Spesial"
            : "Flash Sale"
        : uniqueTags.length === 1
          ? `Promo ${uniqueTags[0]}`
          : "Promo Produk Pilihan";

    const formattedNearestEnd = formatPromoDateId(nearestEndDate);

    const formatPrice = (price: number) =>
        new Intl.NumberFormat("id-ID").format(Math.round(price));

    const handleAddToCart = (
        e: React.MouseEvent,
        product: FlashSaleProductItem,
        priceInfo: ReturnType<typeof getPriceInfo>
    ) => {
        e.preventDefault();
        e.stopPropagation();

        addItem(
            {
                id: product.id,
                sku: product.sku,
                name: product.name,
                brand: product.brand || "",
                price: priceInfo.discountedPriceWithPPN,
                originalPrice: priceInfo.originalPriceWithPPN,
                image: product.image,
                availableToSell: product.availableToSell,
                discountStr: priceInfo.discountStr,
                isCustomerDiscount: priceInfo.isCustomerDiscount,
                basePrice: product.price,
                category: product.category || null,
            },
            1
        );

        const key = String(product.id);
        setAddedMap((prev) => ({ ...prev, [key]: true }));
        setTimeout(() => {
            setAddedMap((prev) => ({ ...prev, [key]: false }));
        }, 1500);
    };

    const viewAllHref =
        selectedTag === "ALL"
            ? "/pencarian?promo=true"
            : `/pencarian?promo=true&promoTag=${encodeURIComponent(selectedTag)}`;

    return (
        <section className="py-8 md:py-10 bg-transparent relative">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="rounded-3xl overflow-hidden border border-red-200/70 bg-white shadow-[0_12px_40px_rgb(220,38,38,0.08)]">
                    {/* Vibrant Flash Sale Header Banner */}
                    <div className="relative overflow-hidden bg-gradient-to-r from-red-600 via-rose-600 to-orange-500 px-5 py-5 md:px-7 md:py-6 text-white">
                        {/* Subtle Decorative Glow */}
                        <div className="pointer-events-none absolute -top-16 -right-16 w-56 h-56 rounded-full bg-yellow-300/20 blur-3xl" />
                        <div className="pointer-events-none absolute -bottom-20 left-1/3 w-64 h-64 rounded-full bg-white/10 blur-3xl" />

                        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-sm border border-white/25 text-[10px] font-black uppercase tracking-widest">
                                        <span className="w-1.5 h-1.5 rounded-full bg-yellow-300 animate-pulse" />
                                        Penawaran Terbatas
                                    </span>
                                    {formattedNearestEnd && (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/20 text-[10px] font-bold tracking-wide text-amber-100">
                                            <CalendarClock className="w-3 h-3 text-yellow-300" />
                                            Periode s/d {formattedNearestEnd}
                                        </span>
                                    )}
                                </div>

                                <h2 className="text-xl sm:text-2xl md:text-3xl font-black tracking-tight flex items-center gap-2.5">
                                    <span className="w-9 h-9 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0 shadow-inner">
                                        <Zap className="w-5 h-5 fill-yellow-300 text-yellow-200" />
                                    </span>
                                    <span>{primaryTitle}</span>
                                    <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full bg-yellow-300 text-red-900 text-xs font-black tracking-wide">
                                        {displayTotalCount} Produk
                                    </span>
                                </h2>

                                <p className="text-xs sm:text-sm text-white/90 font-medium max-w-2xl">
                                    Harga spesial langsung untuk produk pilihan bergaransi resmi &amp; 100% original. Harga sudah termasuk PPN 11%.
                                </p>
                            </div>

                            <Link
                                prefetch={false}
                                href={viewAllHref}
                                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-white text-red-600 hover:bg-yellow-300 hover:text-red-900 font-black text-xs sm:text-sm shadow-md transition-all duration-200 shrink-0 group w-fit"
                            >
                                <span>Lihat Semua Promo</span>
                                <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                            </Link>
                        </div>

                        {/* Interactive Tag Filter Pills (if more than 1 promo tag exists) */}
                        {uniqueTags.length > 1 && (
                            <div className="relative z-10 flex flex-wrap items-center gap-1.5 mt-4 pt-3 border-t border-white/15">
                                <button
                                    type="button"
                                    onClick={() => setSelectedTag("ALL")}
                                    className={cn(
                                        "px-3 py-1 rounded-full text-[11px] font-extrabold transition-all",
                                        selectedTag === "ALL"
                                            ? "bg-white text-red-600 shadow-xs"
                                            : "bg-white/15 text-white hover:bg-white/25"
                                    )}
                                >
                                    Semua ({enrichedProducts.length})
                                </button>
                                {uniqueTags.map((tag) => {
                                    const count = enrichedProducts.filter(
                                        ({ promoLabel }) => promoLabel.toLowerCase() === tag.toLowerCase()
                                    ).length;
                                    const isActive = selectedTag.toLowerCase() === tag.toLowerCase();
                                    return (
                                        <button
                                            key={tag}
                                            type="button"
                                            onClick={() => setSelectedTag(tag)}
                                            className={cn(
                                                "px-3 py-1 rounded-full text-[11px] font-extrabold transition-all",
                                                isActive
                                                    ? "bg-white text-red-600 shadow-xs"
                                                    : "bg-white/15 text-white hover:bg-white/25"
                                            )}
                                        >
                                            {tag} ({count})
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Flash Sale Product Grid */}
                    <div className="p-4 sm:p-5 md:p-6 bg-gradient-to-b from-red-50/35 to-white">
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
                            {visibleItems.map(({ product, priceInfo, promoRule, promoLabel }) => {
                                const isAdded = !!addedMap[String(product.id)];
                                const savingsRp = Math.max(
                                    0,
                                    priceInfo.originalPriceWithPPN - priceInfo.discountedPriceWithPPN
                                );
                                const endLabel = formatPromoDateId(promoRule?.endDate);
                                const theme = getPromoTagTheme(promoLabel);
                                const isVipBetter = priceInfo.isCustomerDiscount && !priceInfo.isProductDiscount;

                                return (
                                    <div
                                        key={product.id}
                                        className="group bg-white rounded-2xl border border-red-100/90 overflow-hidden hover:-translate-y-1 hover:shadow-xl hover:border-red-300/70 transition-all duration-300 flex flex-col h-full shadow-xs"
                                    >
                                        {/* Image & Top Badges */}
                                        <Link
                                            prefetch={false}
                                            href={`/produk/${getProductSlug(product as any)}`}
                                            className="block relative overflow-hidden bg-slate-50/40"
                                        >
                                            <div className="absolute top-2.5 left-2.5 z-10 flex flex-col items-start gap-1">
                                                <PromoBadge
                                                    label={promoLabel}
                                                    savingsPercent={priceInfo.savingsPercent}
                                                    size="sm"
                                                />
                                                {isVipBetter && (
                                                    <VipBadge label="Harga VIP" showPercent={false} size="xs" />
                                                )}
                                            </div>

                                            <div className="aspect-square relative p-3 transition-transform duration-500 group-hover:scale-105">
                                                {product.image ? (
                                                    <Image
                                                        src={product.image}
                                                        alt={product.name}
                                                        fill
                                                        className="object-contain p-2"
                                                        sizes="(max-width: 768px) 50vw, 25vw"
                                                    />
                                                ) : (
                                                    <div className="absolute inset-0 flex items-center justify-center bg-gray-50">
                                                        <div className="w-3/4 h-3/4 bg-gray-100 rounded-lg flex items-center justify-center text-gray-400 text-xs">
                                                            No Image
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </Link>

                                        {/* Info & Promo Price */}
                                        <div className="p-3 sm:p-3.5 flex-1 flex flex-col bg-white">
                                            <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400 mb-0.5">
                                                {product.brand || "SIEMENS"}
                                            </p>
                                            <Link
                                                prefetch={false}
                                                href={`/produk/${getProductSlug(product as any)}`}
                                                className="block mb-1"
                                            >
                                                <h3
                                                    className="text-xs sm:text-sm font-bold text-slate-800 line-clamp-2 group-hover:text-red-600 transition-colors leading-snug min-h-[2.5em]"
                                                    title={product.name}
                                                >
                                                    {product.name}
                                                </h3>
                                            </Link>
                                            <p className="text-[10px] text-slate-400 font-medium mb-2.5">
                                                SKU: {product.sku}
                                            </p>

                                            <div className="mt-auto">
                                                {/* Harga Coret + Harga Promo + Add Button */}
                                                <div className="flex items-end justify-between gap-2 mb-2.5">
                                                    <div className="flex flex-col min-w-0">
                                                        {priceInfo.originalPriceWithPPN >
                                                            priceInfo.discountedPriceWithPPN && (
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                <span className="text-[11px] sm:text-xs text-slate-400 line-through font-medium">
                                                                    Rp {formatPrice(priceInfo.originalPriceWithPPN)}
                                                                </span>
                                                            </div>
                                                        )}
                                                        <p className="text-sm sm:text-base font-black text-red-600 tracking-tight leading-tight">
                                                            Rp {formatPrice(priceInfo.discountedPriceWithPPN)}
                                                        </p>
                                                        {savingsRp > 0 && (
                                                            <span
                                                                className={cn(
                                                                    "mt-1 inline-flex w-fit items-center px-1.5 py-0.5 rounded text-[9px] font-bold border",
                                                                    theme.softPillBg
                                                                )}
                                                            >
                                                                Hemat Rp {formatPrice(savingsRp)}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <button
                                                        type="button"
                                                        onClick={(e) => handleAddToCart(e, product, priceInfo)}
                                                        className={cn(
                                                            "w-8 h-8 rounded-xl flex items-center justify-center transition-all duration-300 shadow-xs hover:scale-105 active:scale-95 shrink-0",
                                                            isAdded
                                                                ? "bg-emerald-500 text-white"
                                                                : "bg-red-50 text-red-600 hover:bg-red-600 hover:text-white"
                                                        )}
                                                        title="Tambah ke Keranjang"
                                                    >
                                                        {isAdded ? (
                                                            <Check className="w-4 h-4" />
                                                        ) : (
                                                            <Plus className="w-4 h-4" />
                                                        )}
                                                    </button>
                                                </div>

                                                {/* Stock & Promo Period Footer */}
                                                <div className="flex flex-wrap items-center justify-between gap-1 border-t border-slate-100 pt-2">
                                                    {product.availableToSell > 0 ? (
                                                        <span className="text-[10px] px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100 font-semibold flex items-center gap-1">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                                            Ready: {product.availableToSell}
                                                        </span>
                                                    ) : (
                                                        <span className="text-[10px] px-2 py-0.5 rounded-lg bg-sky-50 text-sky-700 border border-sky-100 font-semibold flex items-center gap-1">
                                                            <Clock className="w-2.5 h-2.5" />
                                                            Indent
                                                        </span>
                                                    )}

                                                    {endLabel ? (
                                                        <span className="text-[9px] font-bold text-slate-400">
                                                            s/d {endLabel}
                                                        </span>
                                                    ) : priceInfo.productDiscountStockCondition === "READY_ONLY" ? (
                                                        <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
                                                            Khusus Ready
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
