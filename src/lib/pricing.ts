import type { DiscountRule, CategoryMapping as PrismaCategoryMapping } from "@prisma/client";

export type CategoryMapping = PrismaCategoryMapping;

export interface CustomerDiscount {
    discount1: number;
    discount2: number;
    discountCP: string; // "0" or "10+5" etc
    discountCPIndent?: string;
    discountLP: string;
    discountLPIndent?: string;
    discountLighting: string;
    discountLightingIndent?: string;
}

export interface HidePriceRules {
    brands: string[];
    categories: string[];
    contactPhone: string;
}

export type ProductDiscountType = "PERCENTAGE" | "FIXED_AMOUNT" | "FIXED_PRICE";
export type ProductDiscountStockCondition = "READY_ONLY" | "ALL" | "INDENT_ONLY";
export type ProductDiscountApplyMode = "OVERRIDE" | "BEST_PRICE" | "STACK";

export interface ProductDiscountRule {
    id: string;
    sku: string;
    discountType: ProductDiscountType;
    discountValue: number;
    discountFormula?: string; // e.g. "10+5" for tiered percentage discounts
    priceIncludesPPN?: boolean; // Applies to FIXED_AMOUNT / FIXED_PRICE
    stockCondition: ProductDiscountStockCondition;
    applyMode: ProductDiscountApplyMode;
    badgeLabel?: string;
    startDate?: string | null; // "YYYY-MM-DD"
    endDate?: string | null;   // "YYYY-MM-DD"
    isActive: boolean;
    note?: string;
    createdAt: string;
    updatedAt: string;
}

export type ProductDiscountStatus = "ACTIVE" | "SCHEDULED" | "EXPIRED" | "INACTIVE";

export interface PriceInfo {
    originalPrice: number;
    originalPriceWithPPN: number;
    listPrice?: number;
    listPriceWithPPN?: number;
    discountedPrice: number;
    discountedPriceWithPPN: number;
    hasDiscount: boolean;
    isCustomerDiscount: boolean;
    isProductDiscount?: boolean;
    productDiscountLabel?: string | null;
    productDiscountRule?: ProductDiscountRule | null;
    matchedProductDiscountRule?: ProductDiscountRule | null;
    productDiscountStockCondition?: ProductDiscountStockCondition | null;
    prePromoPriceWithPPN?: number;
    savingsPercent?: number;
    discounts: number[];
    discountStr?: string;
    ruleName: string | null;
    isHidden: boolean;
    contactPhone: string | null;
    isMarkedUp?: boolean;
    markupPercent?: number;
    isMarkupExempt?: boolean;
}

export interface MarkupExemptionRule {
    id: string;
    name: string;
    skuPrefix?: string;
    skuPattern?: string; // e.g. "3DB, 5DB, 7DB"
    descriptionPrefix?: string;
    category?: string;
    brand?: string;
    isActive: boolean;
    note?: string;
    createdAt?: string;
}

export const DEFAULT_MARKUP_EXEMPTIONS: MarkupExemptionRule[] = [
    {
        id: "exemption-siemens-mccb-3vj1",
        name: "Siemens MCCB 3VJ1 (3DB, 5DB, 7DB)",
        skuPrefix: "3VJ1",
        skuPattern: "3DB, 5DB, 7DB",
        descriptionPrefix: "Siemens MCCB",
        category: "MCCB",
        brand: "SIEMENS",
        isActive: true,
        note: "Produk Siemens MCCB dengan kode 3VJ1 yang diikuti 3DB, 5DB, dan 7DB dikecualikan dari kenaikan harga 4.545%",
        createdAt: "2026-10-26T00:00:00.000Z",
    },
];

/**
 * Memeriksa apakah produk dikecualikan dari kenaikan harga kategori (misal: Siemens MCCB 3VJ1 dengan kode 3DB, 5DB, 7DB tidak naik 4.545%)
 */
export function isProductExemptFromMarkup(
    sku?: string | null,
    name?: string | null,
    category?: string | null,
    brand?: string | null,
    exemptionRules?: MarkupExemptionRule[] | null
): boolean {
    const rulesToEvaluate = (exemptionRules && exemptionRules.length > 0)
        ? exemptionRules
        : DEFAULT_MARKUP_EXEMPTIONS;

    const cleanSku = (sku || "").trim().toUpperCase();
    const cleanName = (name || "").trim().toUpperCase();
    const cleanCategory = (category || "").trim().toUpperCase();
    const cleanBrand = (brand || "").trim().toUpperCase();

    // Fast check for 3VJ1: Hanya produk yang diikuti dengan -3DB, -5DB, atau -7DB yang bebas markup 4.545%
    if (cleanSku.startsWith("3VJ1")) {
        const parts = cleanSku.split("-");
        const middle = parts.length > 1 ? parts[1].slice(0, 3) : "";
        const isDbVariant = middle === "3DB" || middle === "5DB" || middle === "7DB";
        
        // Selain 3DB, 5DB, dan 7DB (misal 3DA, 0DA, dll), produk 3VJ1 TETAP naik 4.545%
        if (!isDbVariant) {
            return false;
        }

        // Jika termasuk varian 3DB/5DB/7DB, periksa apakah aturan pengecualian aktif
        const matchingRule = rulesToEvaluate.find(r => 
            r.skuPrefix?.toUpperCase() === "3VJ1" || 
            r.id.includes("3vj1")
        );
        if (matchingRule) {
            return matchingRule.isActive;
        }
        return true;
    }

    return rulesToEvaluate.some((rule) => {
        if (!rule.isActive) return false;

        // Cek SKU Prefix jika didefinisikan
        if (rule.skuPrefix && rule.skuPrefix.trim()) {
            const prefix = rule.skuPrefix.trim().toUpperCase();
            if (!cleanSku.startsWith(prefix)) return false;
        }

        // Cek SKU Pattern jika didefinisikan (misal: "3DB, 5DB, 7DB")
        if (rule.skuPattern && rule.skuPattern.trim()) {
            const patterns = rule.skuPattern.split(/[,|]/).map(p => p.trim().toUpperCase()).filter(Boolean);
            const matchesPattern = patterns.some(p => {
                const cleanP = p.replace(/^-/, "");
                return cleanSku.includes(`-${cleanP}`) || cleanSku.includes(p);
            });
            if (!matchesPattern) return false;
        }

        // Cek prefix atau kata kunci nama/deskripsi jika didefinisikan
        if (rule.descriptionPrefix && rule.descriptionPrefix.trim()) {
            const desc = rule.descriptionPrefix.trim().toUpperCase();
            if (!cleanName.startsWith(desc) && !cleanName.includes(desc)) return false;
        }

        // Cek kategori jika didefinisikan
        if (rule.category && rule.category.trim()) {
            const cat = rule.category.trim().toUpperCase();
            if (cleanCategory && cleanCategory !== cat) return false;
        }

        // Cek brand jika didefinisikan
        if (rule.brand && rule.brand.trim()) {
            const br = rule.brand.trim().toUpperCase();
            if (cleanBrand && !cleanBrand.includes(br)) return false;
        }

        return true;
    });
}

// Parse string discount like "10+5" into [10, 5]
export function parseStringDiscount(disc: string): number[] {
    if (!disc || disc === "0") return [];
    return disc.split('+').map(d => parseFloat(d.trim())).filter(d => !isNaN(d) && d > 0 && d <= 100);
}

/**
 * Compute combined percentage from tiered discounts, e.g. "10+5" => 14.5
 */
export function computeCombinedDiscountPercent(disc: string | number): number {
    if (typeof disc === "number") return Math.max(0, Math.min(100, disc));
    const parts = parseStringDiscount(disc);
    if (parts.length === 0) return 0;
    let remaining = 1;
    for (const p of parts) {
        remaining *= (1 - p / 100);
    }
    return parseFloat(((1 - remaining) * 100).toFixed(2));
}

/**
 * Get current date string in Asia/Jakarta timezone as "YYYY-MM-DD"
 */
export function getJakartaDateString(date: Date = new Date()): string {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(date);
}

/**
 * Evaluate current lifecycle status of a ProductDiscountRule
 */
export function getProductDiscountStatus(
    rule: ProductDiscountRule,
    todayJakarta: string = getJakartaDateString()
): ProductDiscountStatus {
    if (!rule.isActive) return "INACTIVE";
    if (rule.startDate && rule.startDate.trim() && todayJakarta < rule.startDate.trim()) {
        return "SCHEDULED";
    }
    if (rule.endDate && rule.endDate.trim() && todayJakarta > rule.endDate.trim()) {
        return "EXPIRED";
    }
    return "ACTIVE";
}

/**
 * Check if a ProductDiscountRule applies to a given stock availability
 */
export function matchesProductDiscountStock(
    rule: ProductDiscountRule,
    availableToSell: number
): boolean {
    const isReady = (availableToSell || 0) > 0;
    if (rule.stockCondition === "READY_ONLY") return isReady;
    if (rule.stockCondition === "INDENT_ONLY") return !isReady;
    return true; // "ALL"
}

/**
 * Find the active matching ProductDiscountRule for a given SKU and stock availability
 */
export function findApplicableProductDiscount(
    sku?: string | null,
    availableToSell: number = 0,
    productDiscounts?: ProductDiscountRule[] | null,
    todayJakarta: string = getJakartaDateString()
): ProductDiscountRule | null {
    if (!sku || !productDiscounts || productDiscounts.length === 0) return null;
    const normalizedSku = sku.trim().toUpperCase();
    if (!normalizedSku) return null;

    for (const rule of productDiscounts) {
        if (rule.sku.trim().toUpperCase() !== normalizedSku) continue;
        if (getProductDiscountStatus(rule, todayJakarta) !== "ACTIVE") continue;
        if (!matchesProductDiscountStock(rule, availableToSell)) continue;
        return rule;
    }
    return null;
}

function toPriceWithPPN(basePrice: number, ppnRate: number = 1.11): number {
    if (basePrice <= 0) return 0;
    const withPpn = Number((basePrice * ppnRate).toFixed(2));
    return Math.ceil(withPpn / 1000) * 1000;
}

/**
 * Compute discounted base (DPP) and PPN-inclusive price from a single ProductDiscountRule applied on inputBasePrice
 */
export function applyProductDiscountToPrice(
    inputBasePrice: number,
    rule: ProductDiscountRule,
    ppnRate: number = 1.11
): { discountedBase: number; discountedWithPPN: number; appliedPercents: number[]; appliedDiscountStr?: string } {
    const inputWithPPN = toPriceWithPPN(inputBasePrice, ppnRate);

    if (inputBasePrice <= 0) {
        return { discountedBase: 0, discountedWithPPN: 0, appliedPercents: [] };
    }

    if (rule.discountType === "PERCENTAGE") {
        const formula = rule.discountFormula?.trim() || String(rule.discountValue || 0);
        const pcts = parseStringDiscount(formula);
        if (pcts.length === 0) {
            return { discountedBase: inputBasePrice, discountedWithPPN: inputWithPPN, appliedPercents: [] };
        }
        let result = inputBasePrice;
        for (const p of pcts) {
            result = result * (1 - p / 100);
        }
        const discountedBase = Math.max(0, result);
        const discountedWithPPN = toPriceWithPPN(discountedBase, ppnRate);
        return {
            discountedBase,
            discountedWithPPN,
            appliedPercents: pcts,
            appliedDiscountStr: pcts.join("+"),
        };
    }

    if (rule.discountType === "FIXED_AMOUNT") {
        const cut = Math.max(0, rule.discountValue || 0);
        if (cut <= 0) {
            return { discountedBase: inputBasePrice, discountedWithPPN: inputWithPPN, appliedPercents: [] };
        }
        if (rule.priceIncludesPPN) {
            const targetWithPPN = Math.max(0, Math.round(inputWithPPN - cut));
            const discountedBase = targetWithPPN / ppnRate;
            const pct = inputWithPPN > 0 ? parseFloat((((inputWithPPN - targetWithPPN) / inputWithPPN) * 100).toFixed(2)) : 0;
            return {
                discountedBase,
                discountedWithPPN: targetWithPPN,
                appliedPercents: pct > 0 ? [pct] : [],
                appliedDiscountStr: pct > 0 ? `${pct}` : undefined,
            };
        }
        const discountedBase = Math.max(0, inputBasePrice - cut);
        const discountedWithPPN = toPriceWithPPN(discountedBase, ppnRate);
        const pct = inputBasePrice > 0 ? parseFloat((((inputBasePrice - discountedBase) / inputBasePrice) * 100).toFixed(2)) : 0;
        return {
            discountedBase,
            discountedWithPPN,
            appliedPercents: pct > 0 ? [pct] : [],
            appliedDiscountStr: pct > 0 ? `${pct}` : undefined,
        };
    }

    // FIXED_PRICE (Harga Promo Langsung)
    const promoVal = Math.max(0, rule.discountValue || 0);
    if (promoVal <= 0) {
        return { discountedBase: inputBasePrice, discountedWithPPN: inputWithPPN, appliedPercents: [] };
    }
    if (rule.priceIncludesPPN) {
        // Guard: never increase price above normal price
        const targetWithPPN = Math.min(inputWithPPN, Math.round(promoVal));
        const discountedBase = targetWithPPN < inputWithPPN ? targetWithPPN / ppnRate : inputBasePrice;
        const pct = inputWithPPN > 0 && targetWithPPN < inputWithPPN
            ? parseFloat((((inputWithPPN - targetWithPPN) / inputWithPPN) * 100).toFixed(2))
            : 0;
        return {
            discountedBase,
            discountedWithPPN: targetWithPPN,
            appliedPercents: pct > 0 ? [pct] : [],
            appliedDiscountStr: pct > 0 ? `${pct}` : undefined,
        };
    }
    const discountedBase = Math.min(inputBasePrice, promoVal);
    const discountedWithPPN = toPriceWithPPN(discountedBase, ppnRate);
    const pct = inputBasePrice > 0 && discountedBase < inputBasePrice
        ? parseFloat((((inputBasePrice - discountedBase) / inputBasePrice) * 100).toFixed(2))
        : 0;
    return {
        discountedBase,
        discountedWithPPN,
        appliedPercents: pct > 0 ? [pct] : [],
        appliedDiscountStr: pct > 0 ? `${pct}` : undefined,
    };
}

export interface SalesProductDiscountResolution {
    basePrice: number;
    normalBasePrice: number;
    d1: number;
    d2: number;
    promoApplied: boolean;
    promoRule: ProductDiscountRule | null;
    isBasePriceDiscounted: boolean;
}

function splitToTwoSalesTiers(formulaOrVal: string | number): [number, number] {
    const tiers = parseStringDiscount(String(formulaOrVal || ""));
    if (tiers.length === 0) return [0, 0];
    if (tiers.length === 1) return [tiers[0], 0];
    if (tiers.length === 2) return [tiers[0], tiers[1]];
    return [tiers[0], computeCombinedDiscountPercent(tiers.slice(1).join("+"))];
}

/**
 * Resolve effective basePrice and 2-tier discounts (d1, d2) for Bulky Order Sales/Admin
 * across ALL discount types (PERCENTAGE, FIXED_AMOUNT, FIXED_PRICE), stock conditions
 * (READY_ONLY, ALL, INDENT_ONLY), and apply modes (OVERRIDE, BEST_PRICE, STACK).
 */
export function resolveSalesProductDiscount(
    productPrice: number,
    sku: string | null | undefined,
    stockStatus: "READY" | "INDENT",
    defaultD1: number,
    defaultD2: number,
    productDiscounts?: ProductDiscountRule[] | null,
    todayJakarta: string = getJakartaDateString()
): SalesProductDiscountResolution {
    const normalBasePrice = productPrice > 0 ? Math.ceil(productPrice / 1000) * 1000 : 0;
    const effectiveStock = stockStatus === "READY" ? 1 : 0;
    const promoRule = findApplicableProductDiscount(sku, effectiveStock, productDiscounts, todayJakarta);

    if (!promoRule || productPrice <= 0) {
        return {
            basePrice: normalBasePrice,
            normalBasePrice,
            d1: defaultD1,
            d2: defaultD2,
            promoApplied: false,
            promoRule: null,
            isBasePriceDiscounted: false,
        };
    }

    const promoCalc = applyProductDiscountToPrice(productPrice, promoRule, 1.11);
    const mode: ProductDiscountApplyMode = promoRule.applyMode || "STACK";

    const applyDirectPromo = (): SalesProductDiscountResolution => {
        if (promoRule.discountType === "PERCENTAGE") {
            const [p1, p2] = splitToTwoSalesTiers(promoRule.discountFormula || promoRule.discountValue);
            if (p1 <= 0 && p2 <= 0) {
                return {
                    basePrice: normalBasePrice,
                    normalBasePrice,
                    d1: defaultD1,
                    d2: defaultD2,
                    promoApplied: false,
                    promoRule: null,
                    isBasePriceDiscounted: false,
                };
            }
            return {
                basePrice: normalBasePrice,
                normalBasePrice,
                d1: p1,
                d2: p2,
                promoApplied: true,
                promoRule,
                isBasePriceDiscounted: false,
            };
        }

        const promoBase = Math.round(promoCalc.discountedBase);
        if (promoBase < normalBasePrice) {
            return {
                basePrice: promoBase,
                normalBasePrice,
                d1: 0,
                d2: 0,
                promoApplied: true,
                promoRule,
                isBasePriceDiscounted: true,
            };
        }

        return {
            basePrice: normalBasePrice,
            normalBasePrice,
            d1: defaultD1,
            d2: defaultD2,
            promoApplied: false,
            promoRule: null,
            isBasePriceDiscounted: false,
        };
    };

    if (mode === "OVERRIDE") {
        return applyDirectPromo();
    }

    // mode === "STACK" atau "BEST_PRICE":
    // Harga promo / potongan / persentase produk DIGABUNG dengan diskon default kategori atau diskon customer/sales!
    if (promoRule.discountType === "PERCENTAGE") {
        const promoEffPct = computeCombinedDiscountPercent(promoRule.discountFormula || promoRule.discountValue);
        if (promoEffPct <= 0) {
            return {
                basePrice: normalBasePrice,
                normalBasePrice,
                d1: defaultD1,
                d2: defaultD2,
                promoApplied: false,
                promoRule: null,
                isBasePriceDiscounted: false,
            };
        }
        if (defaultD1 > 0 && defaultD2 > 0) {
            const combinedDefault = computeCombinedDiscountPercent(`${defaultD1}+${defaultD2}`);
            return {
                basePrice: normalBasePrice,
                normalBasePrice,
                d1: combinedDefault,
                d2: promoEffPct,
                promoApplied: true,
                promoRule,
                isBasePriceDiscounted: false,
            };
        }
        if (defaultD1 > 0) {
            return {
                basePrice: normalBasePrice,
                normalBasePrice,
                d1: defaultD1,
                d2: promoEffPct,
                promoApplied: true,
                promoRule,
                isBasePriceDiscounted: false,
            };
        }
        const [p1, p2] = splitToTwoSalesTiers(promoRule.discountFormula || promoRule.discountValue);
        return {
            basePrice: normalBasePrice,
            normalBasePrice,
            d1: p1,
            d2: p2,
            promoApplied: true,
            promoRule,
            isBasePriceDiscounted: false,
        };
    }

    // FIXED_AMOUNT atau FIXED_PRICE:
    // Ganti / potong harga dasar menjadi promoBase, lalu TETAP kenakan defaultD1 + defaultD2 (diskon kategori / sales / customer)
    const promoBase = Math.round(promoCalc.discountedBase);
    if (promoBase < normalBasePrice) {
        return {
            basePrice: promoBase,
            normalBasePrice,
            d1: defaultD1,
            d2: defaultD2,
            promoApplied: true,
            promoRule,
            isBasePriceDiscounted: true,
        };
    }

    return {
        basePrice: normalBasePrice,
        normalBasePrice,
        d1: defaultD1,
        d2: defaultD2,
        promoApplied: false,
        promoRule: null,
        isBasePriceDiscounted: false,
    };
}

/**
 * Hitung harga dengan kenaikan markup kategori.
 * Dinonaktifkan (0%): harga produk kini mengikuti langsung harga dari Accurate (termasuk Penyesuaian Harga Jual / SPA).
 */
export function getCategoryMarkedUpPrice(
    price: number,
    _category: string | null,
    _categoryMappings: CategoryMapping[],
    _sku?: string | null,
    _name?: string | null,
    _brand?: string | null,
    _exemptionRules?: MarkupExemptionRule[] | null
): number {
    return price;
}

export function calculatePriceInfo(
    productPrice: number,
    productCategory: string | null,
    customer: CustomerDiscount | null,
    categoryMappings: CategoryMapping[],
    availableToSell: number = 0,
    discountRules: DiscountRule[] = [],
    productBrand: string | null = null,
    hidePriceRules: HidePriceRules | null = null,
    _applyCategoryMarkup: boolean = false,
    productSku?: string | null,
    _productName?: string | null,
    _markupExemptions?: MarkupExemptionRule[] | null,
    productDiscounts?: ProductDiscountRule[] | null
): PriceInfo {
    const PPN = 1.11;
    let discounts: number[] = [];
    let ruleName: string | null = null;
    
    // Check if price should be hidden
    let isHidden = false;
    let contactPhone = null;
    if (hidePriceRules) {
        if (productBrand && hidePriceRules.brands.includes(productBrand)) {
            isHidden = true;
            contactPhone = hidePriceRules.contactPhone;
        } else if (productCategory && hidePriceRules.categories.includes(productCategory)) {
            isHidden = true;
            contactPhone = hidePriceRules.contactPhone;
        }
    }

    // Gunakan harga asli langsung dari Accurate (termasuk SPA), tanpa tambahan markup 4.545%
    const basePrice = productPrice;
    const listPriceWithPPN = toPriceWithPPN(basePrice, PPN);
    const isMarkedUp = false;
    const markupPercent = 0;
    const isExempt = false;

    // Hitung diskon default kategori (misal LP 30+30%, CP 30+20%) untuk menentukan Harga Utama tayang di shop
    let defaultCategoryDiscounts: number[] = [];
    let defaultRuleName: string | null = null;
    if (productCategory) {
        const defaultMapping = categoryMappings.find(
            (m) => m.categoryName.trim().toLowerCase() === productCategory.trim().toLowerCase()
        );
        if (defaultMapping) {
            const rule = discountRules.find((r) => r.categoryGroup === defaultMapping.discountType);
            if (rule) {
                const isReady = availableToSell > 0;
                const parsed = parseStringDiscount(isReady ? rule.stockDiscount : rule.indentDiscount);
                if (parsed.length > 0) {
                    defaultCategoryDiscounts = parsed;
                    defaultRuleName = `${rule.categoryGroup} (${isReady ? "Stock" : "Indent"})`;
                }
            }
        }
    }

    let defaultPrice = basePrice;
    for (const d of defaultCategoryDiscounts) {
        defaultPrice = defaultPrice * (1 - d / 100);
    }
    const defaultPriceWithPPN = toPriceWithPPN(defaultPrice, PPN);

    // 1. Logic Customer Discount (Priority 1)
    if (customer) {
        if (customer.discount1 > 0 || customer.discount2 > 0) {
            if (customer.discount1 > 0) discounts.push(customer.discount1);
            if (customer.discount2 > 0) discounts.push(customer.discount2);
            ruleName = "Customer Discount";
        }

        const mapping = productCategory ? categoryMappings.find(
            (m) => m.categoryName.trim().toLowerCase() === productCategory.trim().toLowerCase()
        ) : undefined;

        if (mapping) {
            const discountType = mapping.discountType; // "LP", "CP", "LIGHTING"
            const isReady = availableToSell > 0;

            let specificDiscountStr = "0";
            if (discountType === "CP") {
                specificDiscountStr = isReady ? customer.discountCP : (customer.discountCPIndent || customer.discountCP);
            } else if (discountType === "LP") {
                specificDiscountStr = isReady ? customer.discountLP : (customer.discountLPIndent || customer.discountLP);
            } else if (discountType === "LIGHTING") {
                specificDiscountStr = isReady ? customer.discountLighting : (customer.discountLightingIndent || customer.discountLighting);
            }

            const specificDiscounts = parseStringDiscount(specificDiscountStr);
            if (specificDiscounts.length > 0) {
                discounts = specificDiscounts;
                ruleName = `Customer ${discountType} (${isReady ? 'Stock' : 'Indent'})`;
            }
        }
    }

    // 2. Logic Default Discount (Priority 2 - Only if no customer discount applied)
    if (discounts.length === 0 && defaultCategoryDiscounts.length > 0) {
        discounts = [...defaultCategoryDiscounts];
        ruleName = defaultRuleName;
    }

    let finalPrice = basePrice;
    for (const d of discounts) {
        finalPrice = finalPrice * (1 - d / 100);
    }
    let finalPriceWithPPN = toPriceWithPPN(finalPrice, PPN);
    const prePromoPrice = finalPrice;
    const prePromoPriceWithPPN = finalPriceWithPPN;
    let isCustomerDiscount = !!(ruleName && ruleName.toLowerCase().includes("customer"));
    let discountStr: string | undefined = discounts.length > 0 ? discounts.join("+") : undefined;

    // 3. Logic Product SKU Discount (Diskon Produk Spesifik SKU)
    let isProductDiscount = false;
    let appliedProductRule: ProductDiscountRule | null = null;
    let productDiscountLabel: string | null = null;

    const matchedSkuRule = findApplicableProductDiscount(productSku, availableToSell, productDiscounts);
    if (matchedSkuRule && basePrice > 0) {
        const applyMode: ProductDiscountApplyMode = matchedSkuRule.applyMode || "STACK";

        if (applyMode === "OVERRIDE") {
            // Mode Harga Nett Final: mengganti diskon kategori/customer sepenuhnya (tidak ditambah LP/CP/Customer lagi)
            const promo = applyProductDiscountToPrice(basePrice, matchedSkuRule, PPN);
            const isActuallyDiscounted = promo.discountedBase < basePrice || promo.discountedWithPPN < listPriceWithPPN;

            if (isActuallyDiscounted) {
                finalPrice = promo.discountedBase;
                finalPriceWithPPN = promo.discountedWithPPN;
                isProductDiscount = true;
                isCustomerDiscount = false;
                appliedProductRule = matchedSkuRule;
                productDiscountLabel = matchedSkuRule.badgeLabel?.trim() || "Promo";
                discounts = promo.appliedPercents;
                discountStr = promo.appliedDiscountStr;
                ruleName = productDiscountLabel;
            }
        } else {
            // Mode STACK & BEST_PRICE:
            // Terapkan diskon produk (FIXED_PRICE / FIXED_AMOUNT / PERCENTAGE) ke harga dasar,
            // kemudian TETAP kenakan diskon default kategori (misal LP 30+30%, CP 30+20%) atau diskon customer (VIP)!
            const promoOnBase = applyProductDiscountToPrice(basePrice, matchedSkuRule, PPN);
            const isPromoDiscountingBase =
                promoOnBase.discountedBase < basePrice || promoOnBase.discountedWithPPN < listPriceWithPPN;

            if (isPromoDiscountingBase) {
                let combinedPrice = promoOnBase.discountedBase;
                for (const d of discounts) {
                    combinedPrice = combinedPrice * (1 - d / 100);
                }
                const combinedPriceWithPPN =
                    discounts.length === 0
                        ? promoOnBase.discountedWithPPN
                        : toPriceWithPPN(combinedPrice, PPN);

                if (combinedPrice < finalPrice || combinedPriceWithPPN < finalPriceWithPPN) {
                    finalPrice = combinedPrice;
                    finalPriceWithPPN = combinedPriceWithPPN;
                    isProductDiscount = true;
                    appliedProductRule = matchedSkuRule;
                    productDiscountLabel = matchedSkuRule.badgeLabel?.trim() || "Promo";
                    if (matchedSkuRule.discountType === "PERCENTAGE") {
                        discounts = [...discounts, ...promoOnBase.appliedPercents];
                        discountStr = discounts.join("+");
                    } else {
                        const combinedPct = basePrice > 0
                            ? parseFloat((((basePrice - finalPrice) / basePrice) * 100).toFixed(2))
                            : 0;
                        discounts = combinedPct > 0 ? [combinedPct] : discounts;
                        discountStr = combinedPct > 0 ? `${combinedPct}` : discountStr;
                    }
                    ruleName = ruleName ? `${ruleName} + ${productDiscountLabel}` : productDiscountLabel;
                }
            }
        }
    }

    // Harga Utama di tampilan produk (storefront) sudah terkena diskon default kategori (misal LP 30+30% / CP 30+20%).
    // Sehingga harga coret & persentase hemat pada Flash Sale atau Diskon VIP Customer dihitung dari Harga Utama normal toko,
    // bukan dari List Price mentah (yang akan membuat persentase terlihat terlalu besar).
    let displayOriginalPrice = defaultPrice;
    let displayOriginalPriceWithPPN = defaultPriceWithPPN;
    if (!isProductDiscount && finalPriceWithPPN > defaultPriceWithPPN) {
        // Jika customer memiliki tier khusus yang harganya di atas harga default toko, samakan harga utama dengan harga customer
        // agar tidak terjadi mismatch antara tampilan kartu dan keranjang serta tidak muncul harga coret palsu.
        displayOriginalPrice = finalPrice;
        displayOriginalPriceWithPPN = finalPriceWithPPN;
    } else if (isProductDiscount && prePromoPriceWithPPN > defaultPriceWithPPN && finalPriceWithPPN < prePromoPriceWithPPN) {
        // Jika customer non-VIP (harga normal di atas default toko) melihat produk promo, coret dari harga normal customer tsb.
        displayOriginalPrice = prePromoPrice;
        displayOriginalPriceWithPPN = prePromoPriceWithPPN;
    } else if (isProductDiscount && finalPriceWithPPN >= defaultPriceWithPPN && finalPriceWithPPN < listPriceWithPPN) {
        // Fallback khusus mode OVERRIDE bila harga final masih di atas harga default kategori namun di bawah list price
        displayOriginalPrice = basePrice;
        displayOriginalPriceWithPPN = listPriceWithPPN;
    }

    // Jika diskon customer tidak lebih murah dari harga utama toko, jangan tandai sebagai diskon VIP coret
    if (isCustomerDiscount && !isProductDiscount && finalPriceWithPPN >= displayOriginalPriceWithPPN) {
        isCustomerDiscount = false;
    }

    const hasDiscount = finalPriceWithPPN < displayOriginalPriceWithPPN;
    const savingsPercent = hasDiscount && displayOriginalPriceWithPPN > 0
        ? Math.round(((displayOriginalPriceWithPPN - finalPriceWithPPN) / displayOriginalPriceWithPPN) * 100)
        : 0;

    return {
        originalPrice: displayOriginalPrice,
        originalPriceWithPPN: displayOriginalPriceWithPPN,
        listPrice: basePrice,
        listPriceWithPPN,
        discountedPrice: finalPrice,
        discountedPriceWithPPN: finalPriceWithPPN,
        hasDiscount,
        isCustomerDiscount,
        isProductDiscount,
        productDiscountLabel,
        productDiscountRule: appliedProductRule,
        matchedProductDiscountRule: matchedSkuRule,
        productDiscountStockCondition: (appliedProductRule || matchedSkuRule)?.stockCondition || null,
        prePromoPriceWithPPN,
        savingsPercent,
        discounts,
        discountStr,
        ruleName,
        isHidden,
        contactPhone,
        isMarkedUp,
        markupPercent,
        isMarkupExempt: isExempt
    };
}
