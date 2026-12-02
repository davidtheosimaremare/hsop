import { createHmac } from "crypto";

export interface AccurateProduct {
    id: number;
    no: string;
    name: string;
    itemType: string;
    unitPrice?: number;
    detailSellingPrice?: Array<{
        priceCategory?: {
            id: number;
            name: string;
        };
        unitPrice?: number;
        price?: number;
        priceAmount?: number;
    }>;
    availableToSell?: number;
    itemBrand?: {
        id: number;
        name: string;
    };
    itemCategory?: {
        id: number;
        name: string;
    };
}

/**
 * Get effective selling price for a product from Accurate API.
 * Priority:
 * 1. Check if SKU exists in adjustedPricesMap (harga yang sudah di-adjustment/markup di Accurate)
 * 2. Base unitPrice from Accurate ([Semua])
 */
export function getEffectiveAccuratePrice(ap: AccurateProduct, adjustedPricesMap?: Map<string, number>): number {
    if (!ap) return 0;
    
    if (adjustedPricesMap) {
        const sku = ap.no?.toUpperCase();
        if (sku && adjustedPricesMap.has(sku)) {
            const adjustedPrice = adjustedPricesMap.get(sku);
            if (adjustedPrice && adjustedPrice > 0) {
                return adjustedPrice;
            }
        }
    }

    return ap.unitPrice || 0;
}


/**
 * Global cache object for stock and product metadata to reduce API pressure
 */
const stockCache = new Map<string, { value: number; expiresAt: number }>();
const productCache = {
    data: [] as AccurateProduct[],
    expiresAt: 0
};

const CACHE_TTL_STOCK = 1000 * 60 * 5; // 5 minutes for stock
const CACHE_TTL_PRODUCTS = 1000 * 60 * 30; // 30 minutes for product metadata

/**
 * Generate HMAC SHA256 signature using Node.js Crypto
 */
async function generateHmacSignature(secretKey: string, message: string): Promise<string> {
    const hmac = createHmac("sha256", secretKey);
    hmac.update(message);
    return hmac.digest("base64");
}

/**
 * Generate Accurate API authentication headers
 */
export async function generateAccurateAuthHeaders() {
    const secretKey = process.env.ACCURATE_SECRET_KEY;
    const bearerToken = process.env.ACCURATE_BEARER_TOKEN;

    if (!secretKey || !bearerToken) {
        if (process.env.NODE_ENV === "development") {
            console.warn("Missing Accurate Credentials. Using MOCK Mode.");
            return null; // Signal to use mock
        }
        throw new Error('Accurate API credentials are missing in .env');
    }

    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });

    const parts = formatter.formatToParts(now);
    const getPart = (type: string) => parts.find(p => p.type === type)?.value || "";

    const timestamp = `${getPart('day')}/${getPart('month')}/${getPart('year')} ${getPart('hour')}:${getPart('minute')}:${getPart('second')}`;
    const signatureBase64 = await generateHmacSignature(secretKey, timestamp);

    return {
        'Authorization': `Bearer ${bearerToken}`,
        'X-Api-Signature': signatureBase64,
        'X-Api-Timestamp': timestamp,
        'Content-Type': 'application/json',
    };
}

// Internal function to fetch a single page
async function fetchProductPage(page: number, pageSize: number): Promise<AccurateProduct[]> {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/item/list.do`;
    const url = new URL(endpoint);

    const fields = [
        'id', 'no', 'name', 'itemType',
        'unitPrice', 'detailSellingPrice', 'availableToSell', 'itemCategory', 'itemBrand'
    ].join(',');

    url.searchParams.append('fields', fields);
    url.searchParams.append('sp.page', page.toString());
    url.searchParams.append('sp.pageSize', pageSize.toString());

    try {
        const headers = await generateAccurateAuthHeaders();
        const response = await fetch(url.toString(), {
            method: 'GET',
            headers: headers as HeadersInit,
            cache: 'no-store' // Always fetch fresh — jangan cache saat sync
        });

        if (!response.ok) throw new Error(`Accurate API error: ${response.status}`);
        const result = await response.json();
        if (!result.s) throw new Error(`Accurate API returned unsuccessful response: ${result.d || result.message}`);

        return result.d || [];
    } catch (err) {
        console.error('API call failed', err);
        return [];
    }
}

const MAX_PAGES = 100; // Safety limit

export async function fetchAllProducts(forceRefresh = false): Promise<AccurateProduct[]> {
    // Check local memory cache first (skip if forceRefresh)
    const now = Date.now();
    if (!forceRefresh && productCache.data.length > 0 && productCache.expiresAt > now) {
        return productCache.data;
    }

    const allProducts: AccurateProduct[] = [];
    let page = 1;
    const pageSize = 100;
    let hasMore = true;

    while (hasMore && page <= MAX_PAGES) {
        const products = await fetchProductPage(page, pageSize);
        const validProducts = products.filter(p =>
            !p.name.toUpperCase().includes('UNKNOWN') &&
            p.itemType === 'INVENTORY'
        );

        allProducts.push(...validProducts);
        if (products.length < pageSize) hasMore = false; else page++;
    }

    // Update cache
    productCache.data = allProducts;
    productCache.expiresAt = now + CACHE_TTL_PRODUCTS;

    return allProducts;
}

export async function fetchSingleProduct(itemNo: string): Promise<AccurateProduct | null> {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/item/list.do`;
    const url = new URL(endpoint);

    const fields = [
        'id', 'no', 'name', 'itemType',
        'unitPrice', 'detailSellingPrice', 'availableToSell', 'itemCategory', 'itemBrand'
    ].join(',');

    url.searchParams.append('fields', fields);
    url.searchParams.append('filter.keywords', itemNo);

    try {
        const headers = await generateAccurateAuthHeaders();
        const response = await fetch(url.toString(), {
            method: 'GET',
            headers: headers as HeadersInit,
            cache: 'no-store' // Bypass cache for real-time single fetch
        });

        if (!response.ok) return null;
        const result = await response.json();
        if (!result.s || !result.d || result.d.length === 0) return null;

        // Find the exact match
        const product = result.d.find((p: any) => p.no === itemNo);
        return product || null;
    } catch (err) {
        console.error(`Failed to fetch single product ${itemNo}`, err);
        return null;
    }
}

// --- Customer Logic ---

export interface AccurateCustomer {
    id: number;
    no?: string;
    customerNo?: string;
    name: string;
    contactInfo?: {
        email?: string;
        mobilePhone?: string;
        businessPhone?: string;
        address?: string; 
    };
    billAddress?: {
        street?: string;
    };
    category?: {
        id: number;
        name: string;
    };
}

async function fetchCustomerPage(page: number, pageSize: number): Promise<AccurateCustomer[]> {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/customer/list.do`;
    const url = new URL(endpoint);

    const fields = ['id', 'no', 'customerNo', 'name', 'contactInfo', 'billAddress', 'category'].join(',');
    url.searchParams.append('fields', fields);
    url.searchParams.append('sp.page', page.toString());
    url.searchParams.append('sp.pageSize', pageSize.toString());

    try {
        const headers = await generateAccurateAuthHeaders();
        const response = await fetch(url.toString(), {
            method: 'GET',
            headers: headers as HeadersInit,
            next: { revalidate: 3600 } // Cache 1 hour
        });

        if (!response.ok) throw new Error(`Accurate API error: ${response.status}`);
        const result = await response.json();
        if (!result.s) throw new Error(`Accurate API returned unsuccessful response: ${result.d || result.message}`);

        return result.d || [];
    } catch (err) {
        console.error('API call failed for customers', err);
        return [];
    }
}

export async function fetchAllCustomers(): Promise<AccurateCustomer[]> {
    const allCustomers: AccurateCustomer[] = [];
    let page = 1;
    const pageSize = 100;
    let hasMore = true;

    while (hasMore && page <= MAX_PAGES) {
        const customers = await fetchCustomerPage(page, pageSize);
        allCustomers.push(...customers);
        if (customers.length < pageSize) hasMore = false; else page++;
    }
    return allCustomers;
}

/**
 * Fetch real-time stock for a list of SKUs using the working list.do endpoint.
 * Strategy: Check cache first, then fetch only missing ones.
 */
export async function fetchStockForProducts(skus: string[]): Promise<Map<string, number>> {
    if (skus.length === 0) return new Map();

    const now = Date.now();
    const resultStockMap = new Map<string, number>();
    const missingSkus: string[] = [];

    // 1. Check cache first
    for (const sku of skus) {
        const cached = stockCache.get(sku);
        if (cached && cached.expiresAt > now) {
            resultStockMap.set(sku, cached.value);
        } else {
            missingSkus.push(sku);
        }
    }

    if (missingSkus.length === 0) return resultStockMap;

    // 2. Fetch missing SKUs in batches if needed, or scan again (max 50 pages)
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const skuSet = new Set(missingSkus);
    const pageSize = 100;
    let page = 1;
    let hasMore = true;
    let foundInThisFetchCount = 0;

    while (hasMore && page <= 50) { 
        try {
            const url = new URL(`${host}/accurate/api/item/list.do`);
            url.searchParams.append('fields', 'no,availableToSell');
            url.searchParams.append('sp.page', page.toString());
            url.searchParams.append('sp.pageSize', pageSize.toString());
            
            // OPTIMIZATION: If we only are looking for 1 SKU (like in the Product Detail Page),
            // tell Accurate to ONLY return that SKU. Cuts down 50 pages to 1 page instantly!
            if (missingSkus.length === 1) {
                url.searchParams.append('filter.keywords', missingSkus[0]);
            }

            const headers = await generateAccurateAuthHeaders();
            if (!headers) break;

            // 3-second timeout to prevent server from hanging if Accurate is down
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 3500);

            let response;
            try {
                response = await fetch(url.toString(), {
                    method: 'GET',
                    headers: headers as HeadersInit,
                    cache: 'no-store',
                    signal: controller.signal
                });
            } catch (fetchErr) {
                console.error("Accurate fetch timeout or error:", fetchErr);
                clearTimeout(timeoutId);
                break; // Break the loop if API is unresponsive
            }
            clearTimeout(timeoutId);

            if (!response.ok) break;
            const result = await response.json();
            if (!result.s || !result.d) break;

            const items = result.d as Array<{ no: string; availableToSell?: number }>;

            for (const item of items) {
                // Store EVERY item in cache while we're at it (opportunistic caching)
                const stockVal = item.availableToSell || 0;
                stockCache.set(item.no, { value: stockVal, expiresAt: now + CACHE_TTL_STOCK });
                
                if (skuSet.has(item.no)) {
                    resultStockMap.set(item.no, stockVal);
                    foundInThisFetchCount++;
                }
            }

            if (foundInThisFetchCount >= missingSkus.length || items.length < pageSize) {
                break;
            }
            
            // Safety limit: if we are using filter.keywords, we should NEVER need to go beyond page 1 or 2
            if (missingSkus.length === 1 && page >= 2) break;
            
            // Hard limit overall to 10 pages maximum (1000 items) to prevent 50-second hangs
            if (page >= 10) break;
            
            page++;
        } catch (error) {
            console.error('Failed to fetch stock batch:', error);
            break;
        }
    }

    // CRITICAL FIX: CACHE PENETRATION PREVENTION
    // If a SKU was completely missing from Accurate (e.g. not synced yet or spelling error),
    // we MUST cache it as 0 anyway. Otherwise, the next visitor will trigger another 50-page / timeout scan!
    for (const sku of missingSkus) {
        if (!resultStockMap.has(sku)) {
            stockCache.set(sku, { value: 0, expiresAt: now + CACHE_TTL_STOCK });
            resultStockMap.set(sku, 0); // Return 0 to prevent crashes
        }
    }

    return resultStockMap;
}

// --- Category Logic ---

export interface AccurateItemCategory {
    id: number;
    no: string;
    name: string;
    parent?: {
        id: number;
        name: string;
    } | null;
}

async function fetchCategoryPage(page: number, pageSize: number): Promise<AccurateItemCategory[]> {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/item-category/list.do`;
    const url = new URL(endpoint);

    const fields = ['id', 'no', 'name', 'parent'].join(',');
    url.searchParams.append('fields', fields);
    url.searchParams.append('sp.page', page.toString());
    url.searchParams.append('sp.pageSize', pageSize.toString());

    try {
        const headers = await generateAccurateAuthHeaders();
        const response = await fetch(url.toString(), {
            method: 'GET',
            headers: headers as HeadersInit,
            next: { revalidate: 86400 } // Category cache 24h
        });

        if (!response.ok) throw new Error(`Accurate API error: ${response.status}`);
        const result = await response.json();
        if (!result.s) throw new Error(`Accurate API returned unsuccessful response: ${result.d || result.message}`);

        return result.d || [];
    } catch (err) {
        console.error('API call failed for item categories', err);
        throw err;
    }
}

export async function fetchAllItemCategories(): Promise<AccurateItemCategory[]> {
    const allCategories: AccurateItemCategory[] = [];
    let page = 1;
    const pageSize = 100;
    let hasMore = true;

    while (hasMore && page <= MAX_PAGES) {
        const categories = await fetchCategoryPage(page, pageSize);
        allCategories.push(...categories);
        if (categories.length < pageSize) hasMore = false; else page++;
    }
    return allCategories;
}

// --- Specific Document Fetchers for RFQ Flow ---

export interface AccurateDocument {
    id: number;
    no: string; 
    date: string; 
    customer?: {
        id: number;
        name: string;
    }
    totalAmount?: number;
    status?: string;
}

async function fetchDocumentList(endpoint: string, page: number = 1, pageSize: number = 20, search?: string): Promise<AccurateDocument[]> {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const url = new URL(`${host}/accurate/api/${endpoint}`);

    const fields = ['id', 'number', 'no', 'transDate', 'customer', 'totalAmount', 'status'].join(',');
    url.searchParams.append('fields', fields);
    url.searchParams.append('sp.page', page.toString());
    url.searchParams.append('sp.pageSize', pageSize.toString());
    url.searchParams.append('sp.sort', 'id|desc');

    if (search) url.searchParams.append('filter.keywords', search);

    try {
        const headers = await generateAccurateAuthHeaders();
        if (!headers) return [];

        const response = await fetch(url.toString(), {
            method: 'GET',
            headers: headers as HeadersInit,
            next: { revalidate: 300 } // Document list cache 5 mins
        });

        if (!response.ok) return [];
        const result = await response.json();
        if (!result.s) return [];

        return (result.d || []).map((item: any) => ({
            id: item.id,
            no: item.number || item.no || `#${item.id}`,
            date: item.transDate, 
            customer: item.customer,
            totalAmount: item.totalAmount,
            status: item.status
        }));
    } catch (err) {
        console.error(`API call failed for ${endpoint}`, err);
        return [];
    }
}


export async function fetchAccurateHSQ(page: number = 1, search?: string, pageSize: number = 20) {
    return fetchDocumentList('sales-quotation/list.do', page, pageSize, search);
}

export async function fetchAllAccurateHSQ(): Promise<AccurateDocument[]> {
    const allDocs: AccurateDocument[] = [];
    let page = 1;
    const pageSize = 100;
    const maxPages = 50;

    while (page <= maxPages) {
        const batch = await fetchDocumentList('sales-quotation/list.do', page, pageSize);
        if (batch.length === 0) break;
        allDocs.push(...batch);
        if (batch.length < pageSize) break; 
        page++;
    }
    return allDocs;
}

export async function fetchAccurateHSO(page: number = 1, search?: string) {
    return fetchDocumentList('sales-order/list.do', page, 20, search);
}

export async function fetchAllAccurateHSO(): Promise<AccurateDocument[]> {
    const allDocs: AccurateDocument[] = [];
    let page = 1;
    const pageSize = 100;
    const maxPages = 50;

    while (page <= maxPages) {
        const batch = await fetchDocumentList('sales-order/list.do', page, pageSize);
        if (batch.length === 0) break;
        allDocs.push(...batch);
        if (batch.length < pageSize) break;
        page++;
    }
    return allDocs;
}

export async function fetchAllAccurateDO(): Promise<AccurateDocument[]> {
    const allDocs: AccurateDocument[] = [];
    let page = 1;
    const pageSize = 100;
    let hasMore = true;

    while (hasMore && page <= 50) { 
        const docs = await fetchDocumentList('delivery-order/list.do', page, pageSize);
        allDocs.push(...docs);
        if (docs.length < pageSize) hasMore = false; else page++;
    }
    return allDocs;
}

export async function fetchAccurateSODetail(soId: number): Promise<{
    description?: string;
    toAddress?: string;
    termName?: string;
    number?: string;
    salesQuotationNumber?: string;
    salesQuotationId?: number;
} | null> {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const url = new URL(`${host}/accurate/api/sales-order/detail.do`);
    url.searchParams.append('id', soId.toString());

    try {
        const headers = await generateAccurateAuthHeaders();
        if (!headers) return null;

        const response = await fetch(url.toString(), {
            method: 'GET',
            headers: headers as HeadersInit,
            next: { revalidate: 300 }
        });

        if (!response.ok) return null;
        const result = await response.json();
        if (!result.s) return null;

        const d = result.d;
        const sqRef = d.salesQuotation || d.sourceSQ || d.sourceDocument || null;
        const sqNumber = sqRef?.number || sqRef?.no || d.salesQuotationNo || d.sqNumber || null;
        const sqId = sqRef?.id || d.salesQuotationId || null;

        return {
            description: d.description || d.memo || "",
            toAddress: d.toAddress || "",
            termName: d.term?.name || d.termName || "",
            number: d.number || d.no || "",
            salesQuotationNumber: sqNumber || undefined,
            salesQuotationId: sqId || undefined,
        };
    } catch (err) {
        console.error("Failed to fetch SO detail:", err);
        return null;
    }
}

const DEFAULT_ACCURATE_TAX_NAME = "PPN 11%";
const taxVerifiedCache = new Map<string, number>();
const CACHE_TTL_TAX_VERIFIED = 1000 * 60 * 30; // 30 minutes

/**
 * Ensure every item SKU has default PPN (tax1) configured on its Accurate master record.
 * Accurate's sales-quotation/save.do strictly inherits tax1 from the Item Master:
 * if an item master has tax1Id == null, Accurate ignores useTax1: true on the quotation line.
 */
export async function ensureAccurateItemsHaveTax(skus: string[]): Promise<void> {
    const uniqueSkus = Array.from(new Set(skus.map(s => s?.trim()).filter(Boolean))) as string[];
    if (uniqueSkus.length === 0) return;

    const now = Date.now();
    const skusToCheck = uniqueSkus.filter(sku => {
        const exp = taxVerifiedCache.get(sku.toUpperCase());
        return !exp || exp <= now;
    });

    if (skusToCheck.length === 0) return;

    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const BATCH_SIZE = 5;

    for (let i = 0; i < skusToCheck.length; i += BATCH_SIZE) {
        const batch = skusToCheck.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (sku) => {
            try {
                const headers = await generateAccurateAuthHeaders();
                if (!headers) return;

                const detailUrl = new URL(`${host}/accurate/api/item/detail.do`);
                detailUrl.searchParams.append('no', sku);

                const detailRes = await fetch(detailUrl.toString(), {
                    method: 'GET',
                    headers: headers as HeadersInit,
                    cache: 'no-store'
                });
                if (!detailRes.ok) return;

                const detailData = await detailRes.json();
                if (!detailData.s || !detailData.d) return;

                const item = detailData.d;
                if (item.tax1Id) {
                    taxVerifiedCache.set(sku.toUpperCase(), Date.now() + CACHE_TTL_TAX_VERIFIED);
                    return;
                }

                // Item master has no default PPN -> update master item to set default PPN 11%
                const saveHeaders = await generateAccurateAuthHeaders();
                if (!saveHeaders) return;

                const saveRes = await fetch(`${host}/accurate/api/item/save.do`, {
                    method: 'POST',
                    headers: saveHeaders as HeadersInit,
                    body: JSON.stringify({
                        id: item.id,
                        no: item.no,
                        name: item.name,
                        itemType: item.itemType || "INVENTORY",
                        tax1Name: DEFAULT_ACCURATE_TAX_NAME,
                    })
                });

                const saveData = await saveRes.json();
                if (saveData.s) {
                    console.log(`[Accurate] Auto-set default tax (${DEFAULT_ACCURATE_TAX_NAME}) on item ${sku} (id: ${item.id})`);
                    taxVerifiedCache.set(sku.toUpperCase(), Date.now() + CACHE_TTL_TAX_VERIFIED);
                } else {
                    console.error(`[Accurate] Failed to set default tax on item ${sku}:`, JSON.stringify(saveData));
                }
            } catch (err) {
                console.error(`[Accurate] Error ensuring tax on item ${sku}:`, err);
            }
        }));
    }
}

export async function createAccurateHSQ(quotation: any) {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/sales-quotation/save.do`;

    try {
        const headers = await generateAccurateAuthHeaders();
        if (!headers) return { r: { id: Date.now(), number: `MOCK-HRSQ-${Date.now()}` } };

        // Ensure all items have default PPN configured in Accurate master data so useTax1 applies
        const itemSkus = (quotation.items || []).map((item: any) => item.productSku).filter(Boolean);
        await ensureAccurateItemsHaveTax(itemSkus);

        let resolvedCustomerNo = quotation.customer?.accurateNo || quotation.customer?.accurateCustomerCode;

        // Fallback: If customer is from local DB and missing accurateCustomerCode, fetch it from Accurate using accurateId
        if (!resolvedCustomerNo && quotation.customer?.accurateId) {
            try {
                const detailUrl = `${host}/accurate/api/customer/detail.do?id=${quotation.customer.accurateId}`;
                const detailRes = await fetch(detailUrl, { headers: headers as HeadersInit });
                const detailData = await detailRes.json();
                if (detailData.s && detailData.d?.customerNo) {
                    resolvedCustomerNo = detailData.d.customerNo;
                }
            } catch (e) {
                console.error("Failed to fetch accurate customer no fallback:", e);
            }
        }

        if (!resolvedCustomerNo) {
            resolvedCustomerNo = quotation.clientName || "C.0001";
        }

        const now = new Date();
        const dd = String(now.getDate()).padStart(2, '0');
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const yyyy = now.getFullYear();

        const payload = {
            number: quotation.quotationNo,
            transDate: `${dd}/${mm}/${yyyy}`,
            customerNo: resolvedCustomerNo,
            currencyNo: "IDR",
            taxable: true,
            inclusiveTax: false,
            description: quotation.notes || "",
            toAddress: quotation.customer?.address || quotation.shippingAddress || "",
            paymentTermNo: "", 
            paymentTerm: null,
            detailItem: quotation.items?.map((item: any) => {
                const basePrice = item.basePrice || item.price;
                const netPrice = item.price;
                let itemDiscPercent = undefined;

                if (basePrice > netPrice) {
                    const discPercent = ((basePrice - netPrice) / basePrice) * 100;
                    if (discPercent > 0) itemDiscPercent = parseFloat(discPercent.toFixed(2)).toString();
                }

                return {
                    itemNo: item.productSku,
                    unitPrice: basePrice,
                    quantity: item.quantity,
                    itemDiscPercent: item.discountStr || itemDiscPercent,
                    detailName: item.productName,
                    detailNotes: item.detailNotes,
                    useTax1: true,
                    tax1Name: DEFAULT_ACCURATE_TAX_NAME // Automatically apply PPN 11%
                };
            }) || []
        };

        const saveHeaders = await generateAccurateAuthHeaders();
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: (saveHeaders || headers) as HeadersInit,
            body: JSON.stringify(payload)
        });

        const result = await response.json();
        if (!result.s) {
            console.error("Accurate Create HSQ Error:", JSON.stringify(result));
            return { error: true, message: result.d?.[0] || JSON.stringify(result) };
        }
        return result.r;
    } catch (err: any) {
        console.error('Failed to create HRSQ in Accurate:', err);
        const errMsg = err.cause ? err.cause.message : err.message;
        return { error: true, message: errMsg || "Unknown fetch error" };
    }
}

export async function updateAccurateHSQ(accurateHsqId: number, quotation: any) {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/sales-quotation/save.do`;

    try {
        const headers = await generateAccurateAuthHeaders();
        if (!headers) return null;

        const availableItems = (quotation.items || []).filter((item: any) => item.isAvailable !== false);
        const itemSkus = availableItems.map((item: any) => item.productSku).filter(Boolean);
        await ensureAccurateItemsHaveTax(itemSkus);

        const detailItem: any[] = [];
        for (const item of availableItems) {
            const basePrice = item.basePrice || item.price;
            const netPrice = item.price;
            let itemDiscPercent = undefined;
            if (basePrice > netPrice) {
                const disc = ((basePrice - netPrice) / basePrice) * 100;
                if (disc > 0) itemDiscPercent = parseFloat(disc.toFixed(2)).toString();
            }

            detailItem.push({
                itemNo: item.productSku,
                unitPrice: basePrice,
                quantity: item.quantity,
                itemDiscPercent: item.discountStr || itemDiscPercent,
                detailName: item.productName,
                useTax1: true,
                tax1Name: DEFAULT_ACCURATE_TAX_NAME
            });
        }

        const payload: any = {
            id: accurateHsqId,
            useReplacement: true,
            taxable: true,
            inclusiveTax: false,
            detailItem,
        };

        if (quotation.specialDiscount && quotation.specialDiscount > 0) {
            payload.discountPercent = parseFloat(quotation.specialDiscount.toFixed(2)).toString();
        }

        const saveHeaders = await generateAccurateAuthHeaders();
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: (saveHeaders || headers) as HeadersInit,
            body: JSON.stringify(payload)
        });

        const result = await response.json();
        if (!result.s) return null;
        return result.r;
    } catch (err: any) {
        console.error('[updateAccurateHSQ] Error:', err.message);
        return null;
    }
}

export async function createAccurateCustomer(data: {
    name: string;
    email?: string; 
    phone?: string; 
    address?: string;
    cpName?: string; 
    cpEmail?: string;
    cpPhone?: string;
}) {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/customer/save.do`;

    try {
        const headers = await generateAccurateAuthHeaders();
        if (!headers) {
            const mockNo = `C.${Math.floor(10000 + Math.random() * 90000)}`;
            return { s: true, r: { id: Date.now(), number: mockNo } };
        }

        const payload: any = {
            name: data.name,
            workPhone: data.phone,
            mobilePhone: data.phone,
            email: data.email,
        };

        if (data.address) {
            payload.billStreet = data.address;
            payload.shipStreet = data.address;
        }

        if (data.cpName) {
            payload.detailContact = [
                {
                    name: data.cpName,
                    email: data.cpEmail,
                    mobilePhone: data.cpPhone,
                    bbmPin: data.cpPhone, 
                    position: "Primary Contact",
                    salutation: "MR"
                }
            ];
        }

        const response = await fetch(endpoint, {
            method: 'POST',
            headers: headers as HeadersInit,
            body: JSON.stringify(payload)
        });

        const result = await response.json();
        if (!result.s) return { s: false, message: result.d?.[0] || result.message };
        return { s: true, r: result.r || result.d }; 
    } catch (err: any) {
        console.error('Failed to create Customer in Accurate:', err.message);
        return { s: false, message: err.message };
    }
}

export async function updateAccurateCustomerAddresses(accurateId: number, data: any) {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/customer/save.do`;

    try {
        const headers = await generateAccurateAuthHeaders();
        if (!headers) return { s: false, message: "Mock mode" };

        const payload: any = { id: accurateId };
        if (data.name) payload.name = data.name;
        if (typeof data.shipSameAsBill !== 'undefined') payload.shipSameAsBill = data.shipSameAsBill;

        if (data.billAddress) {
            payload.billStreet = data.billAddress.street + (data.billAddress.district ? `, ${data.billAddress.district}` : "");
            payload.billCity = data.billAddress.city;
            payload.billProvince = data.billAddress.province;
            payload.billZipCode = data.billAddress.zipCode;
        }

        if (data.shipAddress) {
            payload.shipStreet = data.shipAddress.street + (data.shipAddress.district ? `, ${data.shipAddress.district}` : "");
            payload.shipCity = data.shipAddress.city;
            payload.shipProvince = data.shipAddress.province;
            payload.shipZipCode = data.shipAddress.zipCode;
        }

        if (data.contactList) payload.detailContact = data.contactList;
        if (data.shipAddressList) payload.detailShipAddress = data.shipAddressList;

        const response = await fetch(endpoint, {
            method: 'POST',
            headers: headers as HeadersInit,
            body: JSON.stringify(payload)
        });

        return await response.json();
    } catch (err: any) {
        console.error('Failed to update Accurate Customer:', err.message);
        return { s: false, message: err.message };
    }
}

export async function getAccurateCustomerDetail(accurateId: number) {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const url = new URL(`${host}/accurate/api/customer/detail.do`);
    url.searchParams.append('id', accurateId.toString());

    try {
        const headers = await generateAccurateAuthHeaders();
        if (!headers) return null;

        const response = await fetch(url.toString(), {
            method: 'GET',
            headers: headers as HeadersInit,
            next: { revalidate: 3600 }
        });

        const result = await response.json();
        if (!result.s) return null;
        return result.d;
    } catch (err) {
        console.error("Failed to fetch Accurate Customer Detail:", err);
        return null;
    }
}

export async function updateAccurateItemPrice(sku: string, accurateId: number | null, newPrice: number): Promise<{ success: boolean; message: string }> {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/item/save.do`;

    try {
        const headers = await generateAccurateAuthHeaders();
        if (!headers) {
            console.log(`[Accurate Mock] Successfully updated price for ${sku} to Rp ${newPrice}`);
            return { success: true, message: `[MOCK] Berhasil update harga SKU ${sku} ke Rp ${newPrice}` };
        }

        const payload: any = {
            no: sku,
            unitPrice: newPrice
        };
        if (accurateId) {
            payload.id = accurateId;
        }

        const response = await fetch(endpoint, {
            method: 'POST',
            headers: headers as HeadersInit,
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw new Error(`Accurate API error: ${response.status}`);
        }

        const result = await response.json();
        if (!result.s) {
            throw new Error(result.d || result.message || "Gagal menyimpan ke Accurate");
        }

        return { success: true, message: `Berhasil update harga SKU ${sku} ke Rp ${newPrice}` };
    } catch (err: any) {
        console.error(`Gagal update harga SKU ${sku} ke Accurate`, err);
        return { success: false, message: err.message || "Gagal update harga" };
    }
}

export async function updateAccurateItemBrand(sku: string, accurateId: number | null, brandId: number, brandName: string): Promise<{ success: boolean; message: string }> {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/item/save.do`;

    try {
        const headers = await generateAccurateAuthHeaders();
        if (!headers) {
            console.log(`[Accurate Mock] Successfully updated brand for ${sku} to ${brandName} (ID: ${brandId})`);
            return { success: true, message: `[MOCK] Berhasil update brand SKU ${sku} ke ${brandName}` };
        }

        const payload: any = {
            no: sku,
            itemBrandId: brandId
        };
        if (accurateId) {
            payload.id = accurateId;
        }

        const response = await fetch(endpoint, {
            method: 'POST',
            headers: headers as HeadersInit,
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw new Error(`Accurate API error: ${response.status}`);
        }

        const result = await response.json();
        if (!result.s) {
            throw new Error(result.d || result.message || "Gagal menyimpan brand ke Accurate");
        }

        return { success: true, message: `Berhasil update brand SKU ${sku} ke ${brandName} di Accurate` };
    } catch (err: any) {
        console.error(`Gagal update brand SKU ${sku} ke Accurate`, err);
        return { success: false, message: err.message || "Gagal update brand" };
    }
}



export async function searchAccurateCustomers(query: string): Promise<AccurateCustomer[]> {
    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/customer/list.do`;
    const url = new URL(endpoint);

    const fields = ['id', 'no', 'name', 'contactInfo', 'billAddress', 'category'].join(',');
    url.searchParams.append('fields', fields);
    url.searchParams.append('filter.keywords', query);
    url.searchParams.append('sp.page', '1');
    url.searchParams.append('sp.pageSize', '15');

    try {
        const headers = await generateAccurateAuthHeaders();
        const response = await fetch(url.toString(), {
            method: 'GET',
            headers: headers as HeadersInit,
            next: { revalidate: 0 } // No cache for search
        });

        if (!response.ok) throw new Error(`Accurate API error: ${response.status}`);
        const result = await response.json();
        if (!result.s) throw new Error(`Accurate API returned unsuccessful response: ${result.d || result.message}`);

        return result.d || [];
    } catch (err) {
        console.error('API call failed for customer search', err);
        return [];
    }
}

/**
 * Cache for Accurate price adjustment SKUs to reduce API calls
 */
const adjustedPricesCache = {
    data: new Map<string, number>(),
    expiresAt: 0
};
const CACHE_TTL_PRICE_ADJUSTMENTS = 1000 * 60 * 30; // 30 minutes

/**
 * Fetch map of item SKUs to their adjusted selling prices (Kategori Penjualan: Umum)
 */
export async function fetchAdjustedSellingPrices(forceRefresh = false): Promise<Map<string, number>> {
    const now = Date.now();
    if (!forceRefresh && adjustedPricesCache.data.size > 0 && adjustedPricesCache.expiresAt > now) {
        return adjustedPricesCache.data;
    }

    const host = process.env.ACCURATE_API_HOST || "https://zeus.accurate.id";
    const endpoint = `${host}/accurate/api/sellingprice-adjustment/list.do`;
    const adjustedPrices = new Map<string, number>();

    try {
        const allDocs: Array<{ id: number; number: string }> = [];
        let page = 1;
        let totalPages = 1;
        const maxPages = 10;

        while (page <= totalPages && page <= maxPages) {
            const headers = await generateAccurateAuthHeaders();
            if (!headers) return adjustedPrices;

            const url = new URL(endpoint);
            url.searchParams.append('sp.page', page.toString());
            url.searchParams.append('sp.pageSize', '100');

            const response = await fetch(url.toString(), {
                method: 'GET',
                headers: headers as HeadersInit,
                cache: 'no-store'
            });

            if (!response.ok) break;
            const result = await response.json();
            if (!result.s || !result.d) break;

            allDocs.push(...(result.d as Array<{ id: number; number: string }>));
            totalPages = result.sp?.pageCount || 1;
            page++;
        }

        // Fetch SPA details in parallel batches with fresh auth headers while preserving newest-first priority
        const BATCH_SIZE = 5;
        for (let i = 0; i < allDocs.length; i += BATCH_SIZE) {
            const batch = allDocs.slice(i, i + BATCH_SIZE);
            const batchHeaders = await generateAccurateAuthHeaders();
            if (!batchHeaders) break;

            const batchResults = await Promise.all(batch.map(async (doc) => {
                try {
                    const detailUrl = `${host}/accurate/api/sellingprice-adjustment/detail.do?id=${doc.id}`;
                    const detailRes = await fetch(detailUrl, {
                        method: 'GET',
                        headers: batchHeaders as HeadersInit,
                        cache: 'no-store'
                    });
                    if (!detailRes.ok) return null;
                    const detailResult = await detailRes.json();
                    if (!detailResult.s || !detailResult.d) return null;
                    return detailResult.d;
                } catch (err) {
                    console.error(`Failed to fetch selling price adjustment detail for ID ${doc.id}:`, err);
                    return null;
                }
            }));

            for (const detail of batchResults) {
                if (!detail) continue;
                const detailItems = detail.detailItem || [];
                for (const item of detailItems) {
                    const categoryName = (item.priceCategory?.name || detail.priceCategory?.name || "").trim().toLowerCase();
                    if (categoryName === "umum" && item.price > 0) {
                        const sku = item.item?.no?.toUpperCase();
                        if (sku && !adjustedPrices.has(sku)) {
                            adjustedPrices.set(sku, item.price);
                        }
                    }
                }
            }
        }

        adjustedPricesCache.data = adjustedPrices;
        adjustedPricesCache.expiresAt = now + CACHE_TTL_PRICE_ADJUSTMENTS;
    } catch (err) {
        console.error('Failed to fetch Accurate Selling Price Adjustments:', err);
    }

    return adjustedPrices;
}

