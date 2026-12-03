"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { hasPermission, type UserRole } from "@/lib/rbac";
import { memoryCache } from "@/lib/cache";
import { getSiteSetting, updateSiteSetting } from "@/app/actions/settings";
import {
    type ProductDiscountRule,
    type ProductDiscountType,
    type ProductDiscountStockCondition,
    type ProductDiscountApplyMode,
    parseStringDiscount,
    computeCombinedDiscountPercent,
} from "@/lib/pricing";

const SETTING_KEY_PRODUCT_DISCOUNTS = "product_discount_rules";
const CACHE_KEY_PRODUCT_DISCOUNTS = "product-discount-rules";

export interface ProductDiscountProductMeta {
    id: string;
    sku: string;
    name: string;
    price: number;
    availableToSell: number;
    image: string | null;
    category: string | null;
    brand: string | null;
    isVisible: boolean;
}

export interface ProductDiscountWithProduct {
    rule: ProductDiscountRule;
    product: ProductDiscountProductMeta | null;
}

export interface SaveProductDiscountInput {
    id?: string;
    skus: string[];
    discountType: ProductDiscountType;
    discountValue: number;
    discountFormula?: string;
    priceIncludesPPN?: boolean;
    stockCondition: ProductDiscountStockCondition;
    applyMode: ProductDiscountApplyMode;
    badgeLabel?: string;
    startDate?: string | null;
    endDate?: string | null;
    isActive: boolean;
    note?: string;
}

async function assertManageDiscountPermission(): Promise<{ ok: true } | { ok: false; error: string }> {
    const session = await getSession();
    if (!session?.user) {
        return { ok: false, error: "Sesi login telah berakhir. Silakan login kembali." };
    }
    const role = session.user.role as UserRole;
    if (role === "SUPER_ADMIN" || role === "ADMIN" || session.user.email === "admin@hokiindo.co.id") {
        return { ok: true };
    }
    const allowed = await hasPermission(role, "discounts:manage");
    if (!allowed) {
        return { ok: false, error: "Anda tidak memiliki izin untuk mengelola diskon produk." };
    }
    return { ok: true };
}

function revalidateDiscountPaths() {
    memoryCache.invalidate(CACHE_KEY_PRODUCT_DISCOUNTS);
    revalidatePath("/admin/products/product-discounts");
    revalidatePath("/");
    revalidatePath("/pencarian");
    revalidatePath("/kategori", "layout");
    revalidatePath("/produk", "layout");
    revalidatePath("/keranjang");
    revalidatePath("/pesanan-besar");
}

/**
 * Ambil seluruh aturan diskon produk per SKU (di-cache di memoryCache agar cepat di storefront)
 */
export async function getProductDiscountRules(): Promise<ProductDiscountRule[]> {
    try {
        return await memoryCache.getOrFetch<ProductDiscountRule[]>(
            CACHE_KEY_PRODUCT_DISCOUNTS,
            async () => {
                const raw = await getSiteSetting(SETTING_KEY_PRODUCT_DISCOUNTS);
                if (Array.isArray(raw)) {
                    return (raw as unknown) as ProductDiscountRule[];
                }
                return [];
            },
            300 // 5 menit
        );
    } catch (error) {
        console.error("Failed to get product discount rules:", error);
        return [];
    }
}

/**
 * Ambil seluruh aturan diskon produk beserta data produk terbaru dari database (stok & harga Accurate live)
 */
export async function getProductDiscountsWithProducts(): Promise<ProductDiscountWithProduct[]> {
    try {
        const raw = await getSiteSetting(SETTING_KEY_PRODUCT_DISCOUNTS);
        const rules: ProductDiscountRule[] = Array.isArray(raw) ? ((raw as unknown) as ProductDiscountRule[]) : [];

        if (rules.length === 0) return [];

        const skus = Array.from(new Set(rules.map((r) => r.sku.trim()).filter(Boolean)));
        const products = await db.product.findMany({
            where: {
                sku: { in: skus, mode: "insensitive" },
            },
            select: {
                id: true,
                sku: true,
                name: true,
                price: true,
                availableToSell: true,
                image: true,
                category: true,
                brand: true,
                isVisible: true,
            },
        });

        const productMap = new Map<string, ProductDiscountProductMeta>();
        for (const p of products) {
            productMap.set(p.sku.trim().toUpperCase(), {
                id: p.id,
                sku: p.sku,
                name: p.name,
                price: p.price,
                availableToSell: p.availableToSell || 0,
                image: p.image,
                category: p.category,
                brand: p.brand,
                isVisible: p.isVisible,
            });
        }

        // Sort newest updated first
        const sortedRules = [...rules].sort(
            (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
        );

        return sortedRules.map((rule) => ({
            rule,
            product: productMap.get(rule.sku.trim().toUpperCase()) || null,
        }));
    } catch (error) {
        console.error("Failed to fetch product discounts with products:", error);
        return [];
    }
}

/**
 * Pencarian live produk berdasarkan SKU atau nama untuk form pilih SKU di Admin Diskon Produk
 */
export async function searchProductsForDiscount(query: string): Promise<ProductDiscountProductMeta[]> {
    const trimmed = (query || "").trim();
    if (trimmed.length < 2) return [];

    try {
        const terms = trimmed.split(/\s+/).filter(Boolean);
        const products = await db.product.findMany({
            where: {
                AND: terms.map((term) => ({
                    OR: [
                        { sku: { contains: term, mode: "insensitive" } },
                        { name: { contains: term, mode: "insensitive" } },
                    ],
                })),
            },
            select: {
                id: true,
                sku: true,
                name: true,
                price: true,
                availableToSell: true,
                image: true,
                category: true,
                brand: true,
                isVisible: true,
            },
            orderBy: [{ availableToSell: "desc" }, { sku: "asc" }],
            take: 15,
        });

        return products.map((p) => ({
            id: p.id,
            sku: p.sku,
            name: p.name,
            price: p.price,
            availableToSell: p.availableToSell || 0,
            image: p.image,
            category: p.category,
            brand: p.brand,
            isVisible: p.isVisible,
        }));
    } catch (error) {
        console.error("Failed to search products for discount:", error);
        return [];
    }
}

/**
 * Simpan (buat baru untuk 1 atau banyak SKU, atau perbarui 1 aturan existing)
 */
export async function saveProductDiscountRules(input: SaveProductDiscountInput): Promise<{
    success: boolean;
    error?: string;
    savedCount?: number;
}> {
    const perm = await assertManageDiscountPermission();
    if (!perm.ok) return { success: false, error: perm.error };

    try {
        const cleanSkus = Array.from(
            new Set((input.skus || []).map((s) => s.trim()).filter(Boolean))
        );
        if (cleanSkus.length === 0) {
            return { success: false, error: "Pilih minimal 1 SKU produk terlebih dahulu." };
        }

        // Validate discount value & formula
        let normalizedValue = Number(input.discountValue || 0);
        let normalizedFormula: string | undefined = undefined;

        if (input.discountType === "PERCENTAGE") {
            const rawFormula = (input.discountFormula || String(input.discountValue || "")).trim();
            const parsed = parseStringDiscount(rawFormula);
            if (parsed.length === 0) {
                return { success: false, error: "Masukkan persentase diskon yang valid (contoh: 10 atau 10+5)." };
            }
            if (parsed.some((p) => p <= 0 || p >= 100)) {
                return { success: false, error: "Setiap tingkatan persentase diskon harus antara 0,1% hingga 99,9%." };
            }
            normalizedFormula = parsed.join("+");
            normalizedValue = computeCombinedDiscountPercent(normalizedFormula);
        } else {
            if (!isFinite(normalizedValue) || normalizedValue <= 0) {
                return {
                    success: false,
                    error:
                        input.discountType === "FIXED_AMOUNT"
                            ? "Nominal potongan harga harus lebih besar dari Rp 0."
                            : "Harga promo harus lebih besar dari Rp 0.",
                };
            }
            normalizedValue = Math.round(normalizedValue);
        }

        const startDate = input.startDate?.trim() || null;
        const endDate = input.endDate?.trim() || null;
        if (startDate && endDate && startDate > endDate) {
            return { success: false, error: "Tanggal berakhir tidak boleh lebih awal dari tanggal mulai." };
        }

        // Verify SKUs exist in DB & normalize casing to match DB
        const existingProducts = await db.product.findMany({
            where: {
                sku: { in: cleanSkus, mode: "insensitive" },
            },
            select: { sku: true, price: true },
        });
        const skuLookup = new Map<string, { sku: string; price: number }>();
        for (const p of existingProducts) {
            skuLookup.set(p.sku.trim().toUpperCase(), p);
        }

        const missingSkus = cleanSkus.filter((s) => !skuLookup.has(s.toUpperCase()));
        if (missingSkus.length > 0) {
            return {
                success: false,
                error: `SKU tidak ditemukan di database: ${missingSkus.join(", ")}`,
            };
        }

        // Extra safety check for FIXED_PRICE / FIXED_AMOUNT against single SKU price
        if (cleanSkus.length === 1 && input.discountType !== "PERCENTAGE") {
            const prod = skuLookup.get(cleanSkus[0].toUpperCase())!;
            const comparePrice = input.priceIncludesPPN
                ? Math.ceil((prod.price * 1.11) / 1000) * 1000
                : prod.price;

            if (prod.price > 0 && input.discountType === "FIXED_PRICE" && normalizedValue >= comparePrice) {
                return {
                    success: false,
                    error: `Harga promo (Rp ${normalizedValue.toLocaleString("id-ID")}) harus lebih rendah dari harga normal (Rp ${comparePrice.toLocaleString("id-ID")}).`,
                };
            }
            if (prod.price > 0 && input.discountType === "FIXED_AMOUNT" && normalizedValue >= comparePrice) {
                return {
                    success: false,
                    error: `Potongan harga (Rp ${normalizedValue.toLocaleString("id-ID")}) harus lebih kecil dari harga normal (Rp ${comparePrice.toLocaleString("id-ID")}).`,
                };
            }
        }

        const raw = await getSiteSetting(SETTING_KEY_PRODUCT_DISCOUNTS);
        let currentRules: ProductDiscountRule[] = Array.isArray(raw) ? ((raw as unknown) as ProductDiscountRule[]) : [];
        const nowIso = new Date().toISOString();

        if (input.id) {
            // Edit mode for a single existing rule
            const targetSku = skuLookup.get(cleanSkus[0].toUpperCase())!.sku;
            // Remove any other duplicate rule with the same SKU if SKU was changed
            currentRules = currentRules.filter(
                (r) => r.id === input.id || r.sku.trim().toUpperCase() !== targetSku.toUpperCase()
            );
            currentRules = currentRules.map((r) =>
                r.id === input.id
                    ? {
                          ...r,
                          sku: targetSku,
                          discountType: input.discountType,
                          discountValue: normalizedValue,
                          discountFormula: normalizedFormula,
                          priceIncludesPPN: input.discountType === "PERCENTAGE" ? false : !!input.priceIncludesPPN,
                          stockCondition: input.stockCondition,
                          applyMode: input.applyMode,
                          badgeLabel: input.badgeLabel?.trim() || undefined,
                          startDate,
                          endDate,
                          isActive: input.isActive,
                          note: input.note?.trim() || undefined,
                          updatedAt: nowIso,
                      }
                    : r
            );
        } else {
            // Create or upsert for one or multiple SKUs
            for (const rawSku of cleanSkus) {
                const canonicalSku = skuLookup.get(rawSku.toUpperCase())!.sku;
                const existingIdx = currentRules.findIndex(
                    (r) => r.sku.trim().toUpperCase() === canonicalSku.toUpperCase()
                );

                if (existingIdx > -1) {
                    currentRules[existingIdx] = {
                        ...currentRules[existingIdx],
                        sku: canonicalSku,
                        discountType: input.discountType,
                        discountValue: normalizedValue,
                        discountFormula: normalizedFormula,
                        priceIncludesPPN: input.discountType === "PERCENTAGE" ? false : !!input.priceIncludesPPN,
                        stockCondition: input.stockCondition,
                        applyMode: input.applyMode,
                        badgeLabel: input.badgeLabel?.trim() || undefined,
                        startDate,
                        endDate,
                        isActive: input.isActive,
                        note: input.note?.trim() || undefined,
                        updatedAt: nowIso,
                    };
                } else {
                    currentRules.push({
                        id: `pdisc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                        sku: canonicalSku,
                        discountType: input.discountType,
                        discountValue: normalizedValue,
                        discountFormula: normalizedFormula,
                        priceIncludesPPN: input.discountType === "PERCENTAGE" ? false : !!input.priceIncludesPPN,
                        stockCondition: input.stockCondition,
                        applyMode: input.applyMode,
                        badgeLabel: input.badgeLabel?.trim() || undefined,
                        startDate,
                        endDate,
                        isActive: input.isActive,
                        note: input.note?.trim() || undefined,
                        createdAt: nowIso,
                        updatedAt: nowIso,
                    });
                }
            }
        }

        const res = await updateSiteSetting(SETTING_KEY_PRODUCT_DISCOUNTS, currentRules);
        if (!res.success) {
            return { success: false, error: res.error || "Gagal menyimpan aturan diskon produk." };
        }

        revalidateDiscountPaths();
        return { success: true, savedCount: cleanSkus.length };
    } catch (error: any) {
        console.error("Failed to save product discount rules:", error);
        return { success: false, error: error.message || "Terjadi kesalahan saat menyimpan diskon produk." };
    }
}

/**
 * Toggle status aktif/nonaktif aturan diskon produk
 */
export async function toggleProductDiscountRule(id: string, isActive: boolean): Promise<{ success: boolean; error?: string }> {
    const perm = await assertManageDiscountPermission();
    if (!perm.ok) return { success: false, error: perm.error };

    try {
        const raw = await getSiteSetting(SETTING_KEY_PRODUCT_DISCOUNTS);
        const currentRules: ProductDiscountRule[] = Array.isArray(raw) ? ((raw as unknown) as ProductDiscountRule[]) : [];
        const nowIso = new Date().toISOString();

        const updatedRules = currentRules.map((r) =>
            r.id === id ? { ...r, isActive, updatedAt: nowIso } : r
        );

        const res = await updateSiteSetting(SETTING_KEY_PRODUCT_DISCOUNTS, updatedRules);
        if (!res.success) return { success: false, error: res.error };

        revalidateDiscountPaths();
        return { success: true };
    } catch (error: any) {
        console.error("Failed to toggle product discount rule:", error);
        return { success: false, error: error.message || "Gagal mengubah status diskon." };
    }
}

/**
 * Hapus aturan diskon produk berdasarkan ID
 */
export async function deleteProductDiscountRule(id: string): Promise<{ success: boolean; error?: string }> {
    const perm = await assertManageDiscountPermission();
    if (!perm.ok) return { success: false, error: perm.error };

    try {
        const raw = await getSiteSetting(SETTING_KEY_PRODUCT_DISCOUNTS);
        const currentRules: ProductDiscountRule[] = Array.isArray(raw) ? ((raw as unknown) as ProductDiscountRule[]) : [];
        const updatedRules = currentRules.filter((r) => r.id !== id);

        const res = await updateSiteSetting(SETTING_KEY_PRODUCT_DISCOUNTS, updatedRules);
        if (!res.success) return { success: false, error: res.error };

        revalidateDiscountPaths();
        return { success: true };
    } catch (error: any) {
        console.error("Failed to delete product discount rule:", error);
        return { success: false, error: error.message || "Gagal menghapus diskon produk." };
    }
}

/**
 * Ubah seluruh aturan diskon produk yang masih bermode OVERRIDE menjadi mode STACK
 * (Gabung: Harga Promo / Potongan + Diskon Default LP/CP atau Diskon Customer)
 */
export async function convertAllProductDiscountsToStack(): Promise<{
    success: boolean;
    updatedCount?: number;
    error?: string;
}> {
    const perm = await assertManageDiscountPermission();
    if (!perm.ok) return { success: false, error: perm.error };

    try {
        const raw = await getSiteSetting(SETTING_KEY_PRODUCT_DISCOUNTS);
        const currentRules: ProductDiscountRule[] = Array.isArray(raw) ? ((raw as unknown) as ProductDiscountRule[]) : [];
        const nowIso = new Date().toISOString();
        let updatedCount = 0;

        const updatedRules = currentRules.map((r) => {
            if (r.applyMode !== "STACK") {
                updatedCount++;
                return { ...r, applyMode: "STACK" as ProductDiscountApplyMode, updatedAt: nowIso };
            }
            return r;
        });

        if (updatedCount === 0) {
            return { success: true, updatedCount: 0 };
        }

        const res = await updateSiteSetting(SETTING_KEY_PRODUCT_DISCOUNTS, updatedRules);
        if (!res.success) return { success: false, error: res.error };

        revalidateDiscountPaths();
        return { success: true, updatedCount };
    } catch (error: any) {
        console.error("Failed to convert product discounts to STACK:", error);
        return { success: false, error: error.message || "Gagal memperbarui mode diskon produk." };
    }
}
