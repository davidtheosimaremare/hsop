"use server";

import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { cache } from "react";
import { memoryCache } from "@/lib/cache";
import { getProductDiscountRules } from "@/app/actions/product-discounts";
import { getJakartaDateString, getProductDiscountStatus } from "@/lib/pricing";

// Cached lookups for hidden categories/brands (rarely change, safe to cache 1h)
async function getHiddenCategoryNames() {
    return memoryCache.getOrFetch('hidden-categories', async () => {
        const cats = await db.category.findMany({ where: { isVisible: false }, select: { name: true } });
        return cats.map(c => c.name);
    }, 3600);
}

async function getHiddenBrandNames() {
    return memoryCache.getOrFetch('hidden-brands', async () => {
        const brands = await db.brand.findMany({ where: { isVisible: false }, select: { name: true } });
        return brands.map(b => b.name);
    }, 3600);
}

async function getCategoriesTreeCached() {
    return memoryCache.getOrFetch('categories-tree', async () => {
        const categories = await db.category.findMany({
            where: { isVisible: true },
            orderBy: { order: 'asc' },
            include: {
                children: {
                    where: { isVisible: true },
                    orderBy: { order: 'asc' }
                }
            }
        });

        // Sembunyikan kategori PLC dan VSD dari navigasi pohon kategori publik di pencarian
        const isPlcOrVsdCat = (name: string) => {
            const u = name.toUpperCase();
            return u.includes("PLC") || u.includes("VSD");
        };

        const filtered = categories
            .filter(c => !isPlcOrVsdCat(c.name))
            .map(c => ({
                ...c,
                children: c.children.filter(ch => !isPlcOrVsdCat(ch.name))
            }));

        const rootCategories = filtered.filter(c => !c.parentId);
        return rootCategories;
    }, 3600);
}

export async function getCategoriesTree() {
    return getCategoriesTreeCached();
}

async function getBrandsCached() {
    return memoryCache.getOrFetch('brands-list', async () => {
        const brands = await db.brand.findMany({
            where: { isVisible: true },
            orderBy: { name: 'asc' }
        });

        const productCounts = await db.product.groupBy({
            by: ['brand'],
            where: { isVisible: true },
            _count: {
                brand: true
            }
        });

        const brandCounts: Record<string, number> = {};
        productCounts.forEach(pc => {
            if (pc.brand) {
                const key = pc.brand.toUpperCase();
                brandCounts[key] = (brandCounts[key] || 0) + pc._count.brand;
            }
        });

        // Custom display order requested by USER: SIEMENS, G-COMIN, APS
        const customOrder = ["SIEMENS", "G-COMIN", "APS"];

        return brands
            .map(b => ({
                name: b.name,
                displayName: b.alias || b.name,
                count: brandCounts[b.name.toUpperCase()] || 0
            }))
            .filter(b => b.count > 0)
            .sort((a, b) => {
                const indexA = customOrder.indexOf(a.name.toUpperCase());
                const indexB = customOrder.indexOf(b.name.toUpperCase());

                if (indexA !== -1 && indexB !== -1) {
                    return indexA - indexB;
                }
                if (indexA !== -1) return -1;
                if (indexB !== -1) return 1;

                return a.name.localeCompare(b.name);
            });
    }, 300); // 5 minutes cache TTL
}

export async function getBrands() {
    return getBrandsCached();
}

export interface ProductFilterParams {
    query?: string;
    category?: string; // category name or id
    availability?: string; // 'ready', 'all'
    sort?: string; // 'newest', 'price-low', 'price-high', 'popular'
    page?: number;
    pageSize?: number;
    brand?: string;
    pole?: string;    // e.g. '3P', '4P'
    ampere?: string;  // e.g. '1000A', '63A'
    breakingCapacity?: string; // e.g. '55kA', '36kA'
    promoOnly?: boolean;
    promoTag?: string;
}

export async function getPublicProducts({
    query,
    category,
    availability,
    sort = "abjad",
    page = 1,
    pageSize = 20,
    brand,
    pole,
    ampere,
    breakingCapacity,
    promoOnly,
    promoTag
}: ProductFilterParams) {
    const skip = (page - 1) * pageSize;

    // Use cached hidden categories/brands (they rarely change)
    const [hiddenCategoryNames, hiddenBrandNames] = await Promise.all([
        getHiddenCategoryNames(),
        getHiddenBrandNames()
    ]);

    // Sembunyikan produk dengan kategori PLC dan VSD dari tampilan list pencarian
    const hiddenSearchCategories: Prisma.ProductWhereInput[] = [
        { category: { contains: "PLC", mode: "insensitive" } },
        { category: { contains: "VSD", mode: "insensitive" } }
    ];

    const where: Prisma.ProductWhereInput = {
        isVisible: true,
        category: hiddenCategoryNames.length > 0 ? { notIn: hiddenCategoryNames } : undefined,
        brand: hiddenBrandNames.length > 0 ? { notIn: hiddenBrandNames } : undefined,
        NOT: hiddenSearchCategories,
    };

    if (query) {
        const terms = query.trim().split(/\s+/).filter(Boolean);
        if (terms.length > 0) {
            where.AND = terms.map(term => ({
                OR: [
                    { name: { contains: term, mode: "insensitive" } },
                    { sku: { contains: term, mode: "insensitive" } },
                    { description: { contains: term, mode: "insensitive" } },
                ]
            }));
        }
    }

    if (category && category !== "all") {
        const catNode = await db.category.findFirst({
            where: { name: { equals: category, mode: "insensitive" } },
            include: { children: true }
        });

        if (catNode && catNode.children.length > 0) {
            const categoryNames = [catNode.name, ...catNode.children.map(c => c.name)];
            const categoryConditions = categoryNames.map(name => ({
                category: { contains: name, mode: "insensitive" as const }
            }));

            where.AND = [
                ...(Array.isArray(where.AND) ? where.AND : (where.AND ? [where.AND as any] : [])),
                { OR: categoryConditions }
            ];
        } else {
            where.category = { contains: category, mode: "insensitive" };
        }
    }

    if (brand && brand !== "all") {
        // If the brand has an alias, we should still search by the original name in the product table
        // because the product table stores the original name.
        where.brand = { equals: brand, mode: "insensitive" };
    }

    // Stock filter - use database value (synced from Accurate)
    if (availability === "ready") {
        where.availableToSell = { gt: 0 };
    } else if (availability === "indent") {
        where.availableToSell = { lte: 0 };
    }

    // === ELECTRICAL SPEC FILTERS (extracted from product name) ===
    // These filter by matching patterns in the product name
    const specConditions: Prisma.ProductWhereInput[] = [];

    if (pole) {
        // Match patterns like "3P," or "3P " or ", 3P," in product name
        // Using contains with the pole value surrounded by delimiters
        specConditions.push({
            name: { contains: `, ${pole},`, mode: "insensitive" }
        });
    }

    if (ampere) {
        // Match patterns like "1000A" or "1000A," in product name
        specConditions.push({
            name: { contains: ampere, mode: "insensitive" }
        });
    }

    if (breakingCapacity) {
        // Match patterns like "55kA" in product name
        specConditions.push({
            name: { contains: breakingCapacity, mode: "insensitive" }
        });
    }

    if (specConditions.length > 0) {
        where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : (where.AND ? [where.AND as any] : [])),
            ...specConditions
        ];
    }

    // === PROMO / FLASH SALE FILTER ===
    if (promoOnly || promoTag) {
        const discountRules = await getProductDiscountRules();
        const todayJakarta = getJakartaDateString();
        let activeRules = discountRules.filter(
            (r) => getProductDiscountStatus(r, todayJakarta) === "ACTIVE"
        );

        if (promoTag && promoTag.trim()) {
            const targetTag = promoTag.trim().toLowerCase();
            activeRules = activeRules.filter(
                (r) => (r.badgeLabel || "Promo").trim().toLowerCase() === targetTag
            );
        }

        if (activeRules.length === 0) {
            return {
                products: [],
                pagination: {
                    total: 0,
                    page,
                    pageSize,
                    totalPages: 0,
                },
            };
        }

        const promoConditions: Prisma.ProductWhereInput[] = activeRules
            .filter((r) => r.sku && r.sku.trim())
            .map((rule) => {
                const skuFilter = { sku: { equals: rule.sku.trim(), mode: "insensitive" as const } };
                if (rule.stockCondition === "READY_ONLY") {
                    return { ...skuFilter, availableToSell: { gt: 0 } };
                }
                if (rule.stockCondition === "INDENT_ONLY") {
                    return { ...skuFilter, availableToSell: { lte: 0 } };
                }
                return skuFilter;
            });

        if (promoConditions.length === 0) {
            return {
                products: [],
                pagination: {
                    total: 0,
                    page,
                    pageSize,
                    totalPages: 0,
                },
            };
        }

        where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : (where.AND ? [where.AND as any] : [])),
            { OR: promoConditions },
        ];
    }

    let orderBy: Prisma.ProductOrderByWithRelationInput = { createdAt: "desc" };

    switch (sort) {
        case "price-low":
            orderBy = { price: "asc" };
            break;
        case "price-high":
            orderBy = { price: "desc" };
            break;
        case "popular":
            orderBy = [
                { sortWeight: "asc" },
                { name: "asc" }
            ] as any;
            break;
        case "newest":
            orderBy = { createdAt: "desc" };
            break;
        case "abjad":
        case "relevansi":
        default:
            orderBy = [
                { sortWeight: "asc" },
                { name: "asc" }
            ] as any;
            break;
    }

    // Default: Filter for "Siemens" in any field if no query, no category, no brand, and no promo filter is provided
    if (!query && (!category || category === "all") && (!brand || brand === "all") && !promoOnly && !promoTag) {
        where.OR = [
            { name: { contains: "Siemens", mode: "insensitive" } },
            { brand: { contains: "Siemens", mode: "insensitive" } },
            { sku: { contains: "Siemens", mode: "insensitive" } },
            { description: { contains: "Siemens", mode: "insensitive" } },
        ];
    }

    // Simple DB pagination - stock is in database now
    const [products, total] = await Promise.all([
        db.product.findMany({
            where,
            orderBy,
            skip,
            take: pageSize,
        }),
        db.product.count({ where }),
    ]);

    return {
        products,
        pagination: {
            total,
            page,
            pageSize,
            totalPages: Math.ceil(total / pageSize),
        },
    };
}


const getPublicProductBySlugCached = cache(async (slug: string) => {
    // 1. First try matching exact SKU (fastest path - 90%+ of cases)
    const productBySku = await db.product.findUnique({
        where: { sku: slug },
    });
    if (productBySku) return productBySku;

    // 2. Decode in case of special characters
    const decodedSlug = decodeURIComponent(slug);
    if (decodedSlug !== slug) {
        const productByDecodedSku = await db.product.findUnique({
            where: { sku: decodedSlug },
        });
        if (productByDecodedSku) return productByDecodedSku;
    }

    // 3. Smart Suffix & Slash Recovery for old links (e.g. "siemens-mcb-5sl6106-7rc" -> "5SL6106-7RC" or "5SL6106/7RC")
    if (slug.includes("-")) {
        const parts = slug.split("-");
        const candidates: string[] = [];

        // Generate suffix combinations (e.g. "siemens-mcb-5sl6106-7rc", "mcb-5sl6106-7rc", "5sl6106-7rc")
        for (let i = 0; i < parts.length; i++) {
            const candidate = parts.slice(i).join("-");
            if (candidate) {
                candidates.push(candidate);

                // Also add single-slash and double-slash recovery for each candidate
                if (candidate.includes("-")) {
                    const hyphenPositions: number[] = [];
                    for (let j = 0; j < candidate.length; j++) {
                        if (candidate[j] === '-') hyphenPositions.push(j);
                    }

                    // Single-slash candidates (e.g., "5sl6106/7rc")
                    for (const pos of hyphenPositions) {
                        candidates.push(candidate.substring(0, pos) + '/' + candidate.substring(pos + 1));
                    }

                    // Double-slash candidates (e.g., "5sl6106/7rc/p")
                    if (hyphenPositions.length >= 2 && hyphenPositions.length <= 5) {
                        for (let j = 0; j < hyphenPositions.length; j++) {
                            for (let k = j + 1; k < hyphenPositions.length; k++) {
                                const chars = candidate.split('');
                                chars[hyphenPositions[j]] = '/';
                                chars[hyphenPositions[k]] = '/';
                                candidates.push(chars.join(''));
                            }
                        }
                    }
                }
            }
        }

        // Filter out duplicates and very short candidates (less than 3 chars) to avoid false positives
        const uniqueCandidates = Array.from(new Set(candidates)).filter(c => c.length >= 3);

        if (uniqueCandidates.length > 0) {
            const matches = await db.product.findMany({
                where: {
                    OR: uniqueCandidates.map(c => ({
                        sku: { equals: c, mode: "insensitive" }
                    })),
                    isVisible: true
                }
            });

            if (matches.length > 0) {
                // Sort matches to prioritize the one matching the longest SKU (most specific)
                matches.sort((a, b) => b.sku.length - a.sku.length);
                return matches[0];
            }
        }
    }

    // 5. Last resort: search by ID
    return await db.product.findUnique({
        where: { id: slug },
    });
});

export async function getPublicProductBySlug(slug: string) {
    return getPublicProductBySlugCached(slug);
}

async function getRelatedProductsCached(category: string, excludeId: string, name: string = "") {
    const cacheKey = `related:${category}:${excludeId}:${name.slice(0, 40)}`;
    return memoryCache.getOrFetch(cacheKey, async () => {
        // Clean and tokenize current name
        const currentNameLower = name.toLowerCase();
        const currentWords = currentNameLower.split(/[\s,/\-\(\)]+/).filter(w => w.length >= 2);

        // Detect Siemens product series to fetch highly relevant candidates directly from the DB
        const seriesList = ["3wj", "3wa", "3vl", "3rt", "3rv", "3ru", "3ua", "3ld", "5sy", "5sp", "5sl", "3vt", "3vm"];
        const detectedSeries = seriesList.find(series => currentNameLower.includes(series));

        let candidates: any[] = [];

        // 1. Fetch candidates from the same series if detected
        if (detectedSeries) {
            candidates = await db.product.findMany({
                where: {
                    category: category ? { contains: category, mode: "insensitive" as const } : undefined,
                    id: { not: excludeId },
                    isVisible: true,
                    name: { contains: detectedSeries, mode: "insensitive" as const }
                },
                take: 80,
            });
        }

        // 2. Fallback/supplement with other products from the same category
        if (candidates.length < 100) {
            const fallbackCandidates = await db.product.findMany({
                where: {
                    category: category ? { contains: category, mode: "insensitive" as const } : undefined,
                    id: { 
                        not: excludeId,
                        notIn: candidates.map(c => c.id)
                    },
                    isVisible: true,
                },
                take: 100 - candidates.length,
            });
            candidates = [...candidates, ...fallbackCandidates];
        }

        // Compute similarity scores based on overlapping words, heavily prioritizing technical parameters
        const scoredCandidates = candidates.map(product => {
            const nameStr = (product.name || "") as string;
            const productWords = nameStr.toLowerCase().split(/[\s,/\-\(\)]+/).filter((w: string) => w.length >= 2);
            let score = 0;

            for (const word of productWords) {
                if (currentWords.includes(word)) {
                    // Heavily weight technical specs (numerals, poles, amperes, model series like ETU, 3WJ, etc.)
                    const isTechnical = /[0-9]/.test(word) || 
                                        word.endsWith('p') || 
                                        word.endsWith('a') || 
                                        word.endsWith('ka') ||
                                        word.includes('etu') || 
                                        word.includes('3wa') || 
                                        word.includes('3wj') || 
                                        word.includes('3rt') ||
                                        word.includes('3rv') ||
                                        word.includes('3vl');
                    
                    score += isTechnical ? 6 : 1.5;
                }
            }

            return { product, score };
        });

        // Sort by similarity score descending; break ties with newer creation date
        scoredCandidates.sort((a, b) => {
            if (b.score !== a.score) {
                return b.score - a.score;
            }
            return b.product.createdAt.getTime() - a.product.createdAt.getTime();
        });

        let finalProducts = scoredCandidates.slice(0, 8).map(sc => sc.product);

        // Fallback: Same category without keywords if we need to fill the pool
        if (finalProducts.length < 8 && category) {
            const fallbackProducts = await db.product.findMany({
                where: {
                    category: { contains: category, mode: "insensitive" },
                    id: { 
                        not: excludeId,
                        notIn: finalProducts.map(p => p.id) 
                    },
                    isVisible: true
                },
                take: 8 - finalProducts.length,
                orderBy: { createdAt: 'desc' }
            });
            finalProducts = [...finalProducts, ...fallbackProducts];
        }

        return finalProducts.slice(0, 8);
    }, 600); // 10 min TTL
}

export async function getRelatedProducts(category: string, excludeId: string, name: string = "") {
    return getRelatedProductsCached(category, excludeId, name);
}


/**
 * Extract electrical spec filter options from product names.
 * Scans product names in the current search context to find unique:
 * - Pole values (1P, 2P, 3P, 4P)
 * - Ampere ratings (e.g. 63A, 100A, 1000A)
 * - Breaking capacity (e.g. 36kA, 55kA)
 * 
 * Example product name: "SIEMENS ACB, 3WA, 3P, 1000A, 55kA, D/O, ETU300-LSI"
 */
export async function getProductSpecFilters(params: {
    query?: string;
    category?: string;
    brand?: string;
    promoOnly?: boolean;
    promoTag?: string;
}) {
    const cacheKey = `specs:${params.query || ''}:${params.category || ''}:${params.brand || ''}:${params.promoOnly ? '1' : '0'}:${params.promoTag || ''}`;
    
    return memoryCache.getOrFetch(cacheKey, async () => {
        // Build a base where clause matching the current search context
        const [hiddenCategoryNames, hiddenBrandNames] = await Promise.all([
            getHiddenCategoryNames(),
            getHiddenBrandNames()
        ]);

        const hiddenSearchCategories: Prisma.ProductWhereInput[] = [
            { category: { contains: "PLC", mode: "insensitive" } },
            { category: { contains: "VSD", mode: "insensitive" } }
        ];

        const where: Prisma.ProductWhereInput = {
            isVisible: true,
            category: hiddenCategoryNames.length > 0 ? { notIn: hiddenCategoryNames } : undefined,
            brand: hiddenBrandNames.length > 0 ? { notIn: hiddenBrandNames } : undefined,
            NOT: hiddenSearchCategories,
        };

        if (params.query) {
            const terms = params.query.trim().split(/\s+/).filter(Boolean);
            if (terms.length > 0) {
                where.AND = terms.map(term => ({
                    OR: [
                        { name: { contains: term, mode: "insensitive" as const } },
                        { sku: { contains: term, mode: "insensitive" as const } },
                        { description: { contains: term, mode: "insensitive" as const } },
                    ]
                }));
            }
        }

        if (params.category && params.category !== "all") {
            const catNode = await db.category.findFirst({
                where: { name: { equals: params.category, mode: "insensitive" } },
                include: { children: true }
            });

            if (catNode && catNode.children.length > 0) {
                const categoryNames = [catNode.name, ...catNode.children.map(c => c.name)];
                const categoryConditions = categoryNames.map(name => ({
                    category: { contains: name, mode: "insensitive" as const }
                }));
                where.AND = [
                    ...(Array.isArray(where.AND) ? where.AND : (where.AND ? [where.AND as any] : [])),
                    { OR: categoryConditions }
                ];
            } else {
                where.category = { contains: params.category, mode: "insensitive" };
            }
        }

        if (params.brand && params.brand !== "all") {
            where.brand = { equals: params.brand, mode: "insensitive" };
        }

        // Default Siemens filter if no context
        if (!params.query && (!params.category || params.category === "all") && (!params.brand || params.brand === "all") && !params.promoOnly && !params.promoTag) {
            where.OR = [
                { name: { contains: "Siemens", mode: "insensitive" } },
                { brand: { contains: "Siemens", mode: "insensitive" } },
            ];
        }

        // Fetch only names for extraction (lightweight query)
        const productNames = await db.product.findMany({
            where,
            select: { name: true },
            take: 5000, // Reasonable limit
        });

        // Extract specs from names using regex
        const poles = new Set<string>();
        const amperes = new Set<string>();
        const breakingCapacities = new Set<string>();

        // Regex patterns:
        // Pole: standalone "1P", "2P", "3P", "4P" (preceded/followed by comma, space, or boundary)
        const poleRegex = /(?:^|[\s,])(1P|2P|3P|4P)(?:[\s,]|$)/gi;
        // Ampere: number followed by "A" (e.g., 63A, 1000A, 1.6A)  
        const ampereRegex = /(?:^|[\s,])(\d+(?:\.\d+)?A)(?:[\s,]|$)/gi;
        // Breaking capacity: number followed by "kA" (e.g., 36kA, 55kA)
        const kaRegex = /(?:^|[\s,])(\d+(?:\.\d+)?kA)(?:[\s,]|$)/gi;

        for (const { name } of productNames) {
            let match;

            // Extract poles
            poleRegex.lastIndex = 0;
            while ((match = poleRegex.exec(name)) !== null) {
                poles.add(match[1].toUpperCase());
            }

            // Extract ampere
            ampereRegex.lastIndex = 0;
            while ((match = ampereRegex.exec(name)) !== null) {
                amperes.add(match[1].toUpperCase());
            }

            // Extract kA
            kaRegex.lastIndex = 0;
            while ((match = kaRegex.exec(name)) !== null) {
                breakingCapacities.add(match[1].toLowerCase().replace('ka', 'kA'));
            }
        }

        // Sort numerically
        const sortNumeric = (a: string, b: string) => {
            const numA = parseFloat(a);
            const numB = parseFloat(b);
            return numA - numB;
        };

        return {
            poles: Array.from(poles).sort(sortNumeric),
            amperes: Array.from(amperes).sort(sortNumeric),
            breakingCapacities: Array.from(breakingCapacities).sort(sortNumeric),
        };
    }, 600); // 10 minutes TTL
}
