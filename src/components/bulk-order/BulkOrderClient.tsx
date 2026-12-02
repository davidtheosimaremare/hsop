"use client";

import React, { useState, useRef, useEffect } from "react";
import { Search, ShoppingCart, Trash2, CheckCircle2, ChevronRight, FileSpreadsheet, X, UploadCloud, Download, GripVertical, Plus, Minus, RotateCcw, Edit2, RotateCw, AlertCircle, FileDown } from "lucide-react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { useCart } from "@/lib/useCart";
import { searchCustomersForSales } from "@/app/actions/customer";
import { searchProductBySku, searchProductsBySkus, searchBulkProducts, getBulkOrderCategories, BulkOrderProduct, createSalesQuotationAccurate, getNextQuotationNumber } from "@/app/actions/bulk-order";
import { getProductSpecFilters } from "@/app/actions/product-public";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { usePricing } from "@/lib/PricingContext";
import { findApplicableProductDiscount, resolveSalesProductDiscount, type ProductDiscountRule, type SalesProductDiscountResolution } from "@/lib/pricing";
import PromoBadge from "@/components/public/PromoBadge";
import { exportQuotationPDF, exportQuotationExcel, QuotationExportData } from "@/lib/export-quotation";

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import {
    DndContext,
    closestCenter,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
    DragEndEvent
} from '@dnd-kit/core';
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    verticalListSortingStrategy,
    useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface BulkItem extends BulkOrderProduct {
    qty: number;
    finalPrice: number;
    originalPrice?: number;
    hasDiscount: boolean;
    isCustomerDiscount?: boolean;
    stockStatus?: 'READY' | 'INDENT';
    customId: string;
    isCustom?: boolean;
    isNotFound?: boolean;
    salesDiscount1?: number;
    salesDiscount2?: number;
    isManualDiscount?: boolean;
    customPrice?: number;
}

const isPlcOrVsd = (category?: string | null): boolean => {
    if (!category) return false;
    const u = category.trim().toUpperCase();
    return u.includes("PLC") || u.includes("VSD");
};


export default function BulkOrderClient() {
    const [items, setItems] = useState<BulkItem[]>(() => {
        if (typeof window === 'undefined') return [];
        try {
            const saved = localStorage.getItem('bulk-order-items');
            return saved ? JSON.parse(saved) : [];
        } catch {
            return [];
        }
    });
    const [skuInput, setSkuInput] = useState("");
    const [activeTab, setActiveTab] = useState<'search' | 'paste' | 'excel'>('search');
    const [pasteContent, setPasteContent] = useState("");
    const [isProcessingPaste, setIsProcessingPaste] = useState(false);
    const [isSearching, setIsSearching] = useState(false);
    const [isSearchingSuggestions, setIsSearchingSuggestions] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    const [suggestions, setSuggestions] = useState<BulkOrderProduct[]>([]);
    const [showSuggestions, setShowSuggestions] = useState(false);


    // Custom Product Modal State
    const [notes, setNotes] = useState("Status STOCK tidak mengikat\nStatus NO STOCK indent 14-16 weeks\nPrice Loco Jabodetabek\nValidity for a month");
    const [customerQuery, setCustomerQuery] = useState("");
    const [customerSearchResults, setCustomerSearchResults] = useState<any[]>([]);
    const [selectedCustomer, setSelectedCustomer] = useState<any | null>(null);
    const [projectName, setProjectName] = useState("");
    const [isSearchingCustomer, setIsSearchingCustomer] = useState(false);
    const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
    const [customProduct, setCustomProduct] = useState({
        sku: "",
        name: "",
        price: 0,
        qty: 1
    });

    // Replace Product Modal State
    const [replaceState, setReplaceState] = useState<{isOpen: boolean, customId: string | null}>({isOpen: false, customId: null});
    const [replaceInput, setReplaceInput] = useState("");
    const [replaceCategory, setReplaceCategory] = useState("all");
    const [replaceStock, setReplaceStock] = useState<"all" | "ready">("all");
    const [replacePole, setReplacePole] = useState("");
    const [replaceAmpere, setReplaceAmpere] = useState("");
    const [replaceKa, setReplaceKa] = useState("");
    const [categories, setCategories] = useState<string[]>([]);
    const [availableSpecs, setAvailableSpecs] = useState<{ poles: string[]; amperes: string[]; breakingCapacities: string[]; }>({ poles: [], amperes: [], breakingCapacities: [] });
    
    // Delete Confirmation State
    const [itemToDelete, setItemToDelete] = useState<{ id: string; name: string; sku: string } | null>(null);
    const [replaceSuggestions, setReplaceSuggestions] = useState<BulkOrderProduct[]>([]);
    const [isSearchingReplace, setIsSearchingReplace] = useState(false);
    const replaceDebounceRef = useRef<NodeJS.Timeout | null>(null);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const searchContainerRef = useRef<HTMLDivElement>(null);
    const debounceRef = useRef<NodeJS.Timeout | null>(null);
    const { addItem } = useCart();
    const router = useRouter();
    const { getPriceInfo, isLoggedIn, customerDiscount, categoryMappings, discountRules, userRole, productDiscounts } = usePricing();
    const isSalesUser = userRole === 'SALES' || userRole === 'ADMIN' || userRole === 'SUPER_ADMIN';

    const [isCreatingAccurateSq, setIsCreatingAccurateSq] = useState(false);
    const [nextHsqNo, setNextHsqNo] = useState<string>("");
    const [isSyncingHsq, setIsSyncingHsq] = useState(false);
    const [hideDiscountInAccurate, setHideDiscountInAccurate] = useState(false);
    const [mergeAll, setMergeAll] = useState(false);

    const [bulkDisc1, setBulkDisc1] = useState<number>(30);
    const [bulkDisc2, setBulkDisc2] = useState<number>(37);

    // New states for category-specific discounts
    const [discountTab, setDiscountTab] = useState<'all' | 'category'>('all');
    const [lpStockDisc1, setLpStockDisc1] = useState<number>(30);
    const [lpStockDisc2, setLpStockDisc2] = useState<number>(37);
    const [lpIndentDisc1, setLpIndentDisc1] = useState<number>(30);
    const [lpIndentDisc2, setLpIndentDisc2] = useState<number>(37);

    const [cpStockDisc1, setCpStockDisc1] = useState<number>(30);
    const [cpStockDisc2, setCpStockDisc2] = useState<number>(37);
    const [cpIndentDisc1, setCpIndentDisc1] = useState<number>(30);
    const [cpIndentDisc2, setCpIndentDisc2] = useState<number>(37);

    const getDefaultCategorySalesDiscount = (category: string | null | undefined, stockStatus: 'READY' | 'INDENT'): { d1: number; d2: number } => {
        if (isPlcOrVsd(category)) {
            return { d1: 0, d2: 0 };
        }
        const mapping = categoryMappings.find(
            m => m.categoryName.trim().toLowerCase() === (category || '').trim().toLowerCase()
        );
        const discountType = mapping?.discountType;

        const d1 = (discountType === 'LP' && stockStatus === 'READY') ? lpStockDisc1 :
                   (discountType === 'LP' && stockStatus === 'INDENT') ? lpIndentDisc1 :
                   (discountType === 'CP' && stockStatus === 'READY') ? cpStockDisc1 :
                   (discountType === 'CP' && stockStatus === 'INDENT') ? cpIndentDisc1 :
                   bulkDisc1;

        const d2 = (discountType === 'LP' && stockStatus === 'READY') ? lpStockDisc2 :
                   (discountType === 'LP' && stockStatus === 'INDENT') ? lpIndentDisc2 :
                   (discountType === 'CP' && stockStatus === 'READY') ? cpStockDisc2 :
                   (discountType === 'CP' && stockStatus === 'INDENT') ? cpIndentDisc2 :
                   bulkDisc2;

        return { d1, d2 };
    };

    const getItemSalesResolution = (item: {
        price: number;
        category?: string | null;
        sku?: string;
        stockStatus?: 'READY' | 'INDENT';
        availableToSell?: number;
        salesDiscount1?: number;
        salesDiscount2?: number;
        isManualDiscount?: boolean;
        customPrice?: number;
    }): SalesProductDiscountResolution => {
        const normalBasePrice = item.price > 0 ? Math.ceil(item.price / 1000) * 1000 : 0;
        if (isPlcOrVsd(item.category)) {
            const customVal = item.customPrice !== undefined && item.customPrice !== null && !isNaN(item.customPrice) && item.customPrice > 0 ? item.customPrice : 0;
            return {
                basePrice: customVal,
                normalBasePrice,
                d1: item.salesDiscount1 || 0,
                d2: item.salesDiscount2 || 0,
                promoApplied: false,
                promoRule: null,
                isBasePriceDiscounted: false,
            };
        }
        if (item.customPrice !== undefined && item.customPrice !== null && !isNaN(item.customPrice) && item.customPrice > 0) {
            return {
                basePrice: item.customPrice,
                normalBasePrice,
                d1: item.salesDiscount1 || 0,
                d2: item.salesDiscount2 || 0,
                promoApplied: false,
                promoRule: null,
                isBasePriceDiscounted: false,
            };
        }
        const stockStatus: 'READY' | 'INDENT' =
            item.stockStatus === 'READY' || item.stockStatus === 'INDENT'
                ? item.stockStatus
                : (item.availableToSell || 0) > 0
                ? 'READY'
                : 'INDENT';
        const rowD1 = item.salesDiscount1 || 0;
        const rowD2 = item.salesDiscount2 || 0;
        const hasRowDiscount = rowD1 > 0 || rowD2 > 0;
        // Evaluasi promo terhadap diskon aktual baris (rowD1, rowD2) agar:
        // - Saat kolom diskon kosong (0% + 0%), promo FIXED_PRICE / FIXED_AMOUNT langsung aktif di semua mode
        // - Saat baris punya diskon sales (misal 30+37%), BEST_PRICE membandingkan terhadap diskon baris tsb
        const resolved = resolveSalesProductDiscount(
            item.price,
            item.sku,
            stockStatus,
            rowD1,
            rowD2,
            productDiscounts
        );

        // Cegah double-discount jika BEST_PRICE/STACK memilih FIXED_PRICE sementara baris punya diskon > 0
        if (
            resolved.promoApplied &&
            resolved.isBasePriceDiscounted &&
            resolved.promoRule?.discountType === 'FIXED_PRICE' &&
            resolved.promoRule?.applyMode !== 'OVERRIDE' &&
            hasRowDiscount
        ) {
            return {
                basePrice: normalBasePrice,
                normalBasePrice,
                d1: rowD1,
                d2: rowD2,
                promoApplied: false,
                promoRule: null,
                isBasePriceDiscounted: false,
            };
        }

        // Jika baris secara eksplisit cocok dengan diskon persentase promo langsung (misal setelah klik "Pakai Flash Sale")
        if (!resolved.promoApplied && hasRowDiscount) {
            const direct = resolveSalesProductDiscount(item.price, item.sku, stockStatus, 0, 0, productDiscounts);
            if (
                direct.promoApplied &&
                direct.promoRule?.discountType === 'PERCENTAGE' &&
                direct.d1 === rowD1 &&
                direct.d2 === rowD2
            ) {
                return direct;
            }
        }

        return resolved;
    };

    const getItemBasePrice = (item: {
        price: number;
        category?: string | null;
        finalPrice?: number;
        sku?: string;
        name?: string;
        customPrice?: number;
        stockStatus?: 'READY' | 'INDENT';
        availableToSell?: number;
        salesDiscount1?: number;
        salesDiscount2?: number;
        isManualDiscount?: boolean;
    }) => {
        // Khusus PLC dan VSD, harga dibuat kosong & harus diisi manual oleh sales/admin (tidak memakai item.price dari db)
        if (isPlcOrVsd(item.category)) {
            if (item.customPrice !== undefined && item.customPrice !== null && !isNaN(item.customPrice) && item.customPrice > 0) {
                return item.customPrice;
            }
            return 0;
        }

        // Jika ada harga kustom yang diinputkan oleh Admin / Sales untuk item lain
        if (item.customPrice !== undefined && item.customPrice !== null && !isNaN(item.customPrice) && item.customPrice > 0) {
            return item.customPrice;
        }
        if (isSalesUser) {
            return getItemSalesResolution(item).basePrice;
        }
        return item.finalPrice ?? item.price;
    };

    const applyPromoToItem = (customId: string) => {
        setItems(prev => prev.map(item => {
            if (item.customId !== customId) return item;
            const stockStatus: 'READY' | 'INDENT' =
                item.stockStatus === 'READY' || item.stockStatus === 'INDENT'
                    ? item.stockStatus
                    : (item.availableToSell || 0) > 0
                    ? 'READY'
                    : 'INDENT';
            // Evaluasi promo langsung terhadap 0% + 0% agar harga/persen promo langsung terpakai
            const direct = resolveSalesProductDiscount(item.price, item.sku, stockStatus, 0, 0, productDiscounts);
            if (!direct.promoApplied) return item;
            return {
                ...item,
                salesDiscount1: direct.d1,
                salesDiscount2: direct.d2,
                isManualDiscount: true,
            };
        }));
    };

    const updateItemCustomPrice = (customId: string, newPrice: number) => {
        setItems(prev => prev.map(item => {
            if (item.customId === customId) {
                const validPrice = Math.max(0, newPrice);
                return {
                    ...item,
                    customPrice: validPrice > 0 ? validPrice : undefined,
                    finalPrice: validPrice,
                    price: validPrice
                };
            }
            return item;
        }));
    };

    const getInitialSalesDiscount = (category: string | null, stockStatus: 'READY' | 'INDENT', sku?: string, price: number = 0): { d1: number; d2: number } => {
        // Untuk kategori PLC dan VSD, diskon awal diset 0% agar harga kustom yang dimasukkan murni menjadi harga Accurate
        if (isPlcOrVsd(category)) {
            return { d1: 0, d2: 0 };
        }

        const defDisc = getDefaultCategorySalesDiscount(category, stockStatus);
        const resolved = resolveSalesProductDiscount(
            price > 0 ? price : 1000000,
            sku,
            stockStatus,
            defDisc.d1,
            defDisc.d2,
            productDiscounts
        );
        return { d1: resolved.d1, d2: resolved.d2 };
    };

    const applyBulkDiscount = () => {
        let promoProtectedCount = 0;
        setItems(prev => prev.map(item => {
            if (isPlcOrVsd(item.category)) return item;
            const stockStatus: 'READY' | 'INDENT' = item.stockStatus === 'READY' ? 'READY' : 'INDENT';
            const resolved = resolveSalesProductDiscount(
                item.price,
                item.sku,
                stockStatus,
                bulkDisc1,
                bulkDisc2,
                productDiscounts
            );
            if (resolved.promoApplied) promoProtectedCount++;
            return {
                ...item,
                salesDiscount1: resolved.d1,
                salesDiscount2: resolved.d2,
                isManualDiscount: false,
            };
        }));
        toast.success(
            promoProtectedCount > 0
                ? `Diskon masal ${bulkDisc1}% + ${bulkDisc2}% diterapkan (${promoProtectedCount} SKU mengikuti aturan Diskon Produk aktif).`
                : `Diskon masal ${bulkDisc1}% + ${bulkDisc2}% diterapkan ke semua produk.`
        );
    };

    const applyCategoryDiscount = () => {
        let lpCount = 0;
        let cpCount = 0;
        let promoCount = 0;
        setItems(prev => prev.map(item => {
            if (item.isCustom || item.isNotFound || isPlcOrVsd(item.category)) return item;

            const mapping = categoryMappings.find(
                m => m.categoryName.trim().toLowerCase() === (item.category || '').trim().toLowerCase()
            );
            const discountType = mapping?.discountType;
            const stockStatus: 'READY' | 'INDENT' = item.stockStatus === 'READY' ? 'READY' : 'INDENT';
            const isReady = stockStatus === 'READY';

            let targetD1 = item.salesDiscount1 || 0;
            let targetD2 = item.salesDiscount2 || 0;

            if (discountType === 'LP') {
                targetD1 = isReady ? lpStockDisc1 : lpIndentDisc1;
                targetD2 = isReady ? lpStockDisc2 : lpIndentDisc2;
                lpCount++;
            } else if (discountType === 'CP') {
                targetD1 = isReady ? cpStockDisc1 : cpIndentDisc1;
                targetD2 = isReady ? cpStockDisc2 : cpIndentDisc2;
                cpCount++;
            }

            const resolved = resolveSalesProductDiscount(
                item.price,
                item.sku,
                stockStatus,
                targetD1,
                targetD2,
                productDiscounts
            );
            if (resolved.promoApplied) promoCount++;

            return {
                ...item,
                salesDiscount1: resolved.d1,
                salesDiscount2: resolved.d2,
                isManualDiscount: false,
            };
        }));
        toast.success(
            promoCount > 0
                ? `Diskon kategori diterapkan: ${lpCount} LV, ${cpCount} CP (${promoCount} SKU mengikuti aturan Diskon Produk aktif).`
                : `Diskon kategori diterapkan: ${lpCount} item Low Voltage & ${cpCount} item Control Product.`
        );
    };

    const fetchNextHsq = async () => {
        setIsSyncingHsq(true);
        try {
            const num = await getNextQuotationNumber();
            setNextHsqNo(num);
        } catch (e) {
            console.error(e);
        } finally {
            setIsSyncingHsq(false);
        }
    };

    useEffect(() => {
        if (userRole === 'SALES') {
            fetchNextHsq();
        }
    }, [userRole]);

    const updateItemDiscount = (id: string, field: 'd1' | 'd2', value: number) => {
        setItems(prev => prev.map(item => {
            if (item.customId === id) {
                return { 
                    ...item, 
                    salesDiscount1: field === 'd1' ? value : item.salesDiscount1,
                    salesDiscount2: field === 'd2' ? value : item.salesDiscount2,
                    isManualDiscount: true
                };
            }
            return item;
        }));
    };

    const updateQtyDirect = (id: string, newQty: number) => {
        const qty = Math.max(1, isNaN(newQty) ? 1 : newQty);

        setItems(prev => {
            const item = prev.find(i => i.customId === id);
            if (!item) return prev;

            // MERGE ALL MODE atau Custom / Indent items: langsung update qty saja
            if (mergeAll || item.isCustom || item.stockStatus !== 'READY' || id.endsWith('-MERGE')) {
                return prev.map(i => i.customId === id ? { ...i, qty } : i);
            }

            const stock = Number(item.availableToSell || 0);
            // No stock info → just update directly
            if (stock <= 0) {
                return prev.map(i => i.customId === id ? { ...i, qty } : i);
            }

            const readyQty = Math.min(qty, stock);
            const indentQty = qty - readyQty;

            // Derive the paired INDENT customId (same product id pattern)
            const productId = id.replace('-READY', '');
            const indentId = `${productId}-INDENT`;

            let newList = prev.map(i => {
                if (i.customId === id) return { ...i, qty: readyQty };
                return i;
            });

            if (indentQty > 0) {
                const existingIndentIdx = newList.findIndex(i => i.customId === indentId);
                if (existingIndentIdx > -1) {
                    // Update existing INDENT row
                    newList = newList.map(i =>
                        i.customId === indentId ? { ...i, qty: indentQty } : i
                    );
                } else {
                    // Create new INDENT row right after the READY row
                    const readyIdx = newList.findIndex(i => i.customId === id);
                    const indentPriceInfo = getPriceInfo(item.price, item.category, 0, item.brand || null, false, item.sku, item.name);
                    const indentDiscounts = getInitialSalesDiscount(item.category, 'INDENT', item.sku, item.price);
                    const isPlcVsd = isPlcOrVsd(item.category);
                    const indentItem: BulkItem = {
                        ...item,
                        qty: indentQty,
                        finalPrice: isPlcVsd ? (item.customPrice || 0) : indentPriceInfo.discountedPriceWithPPN,
                        originalPrice: isPlcVsd ? undefined : (indentPriceInfo.hasDiscount ? indentPriceInfo.originalPriceWithPPN : undefined),
                        hasDiscount: isPlcVsd ? false : indentPriceInfo.hasDiscount,
                        isCustomerDiscount: isPlcVsd ? false : indentPriceInfo.isCustomerDiscount,
                        stockStatus: 'INDENT',
                        customId: indentId,
                        salesDiscount1: userRole === 'SALES' ? indentDiscounts.d1 : undefined,
                        salesDiscount2: userRole === 'SALES' ? indentDiscounts.d2 : undefined,
                        customPrice: item.customPrice
                    };
                    newList.splice(readyIdx + 1, 0, indentItem);
                    toast.info(`Pesanan total ${qty} melebihi stok Ready (${stock}). Sisa ${indentQty} otomatis dialihkan ke status Indent.`);
                }
            } else {
                // Remove INDENT row if it exists and we no longer need it
                newList = newList.filter(i => i.customId !== indentId);
            }

            return newList;
        });
    };
    
    
    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8,
            },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
    );

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;

        if (over && active.id !== over.id) {
            const oldIndex = items.findIndex((item) => item.customId === active.id);
            const newIndex = items.findIndex((item) => item.customId === over.id);

            const newItems = arrayMove(items, oldIndex, newIndex);
            setItems(newItems);
        }
    };

    // Customer search useEffect - calls server action
    useEffect(() => {
        if (!customerQuery || customerQuery.trim().length < 2) {
            setCustomerSearchResults([]);
            return;
        }
        const timer = setTimeout(async () => {
            setIsSearchingCustomer(true);
            try {
                const data = await searchCustomersForSales(customerQuery);
                setCustomerSearchResults(Array.isArray(data) ? data : []);
            } catch (e) {
                console.error("Customer search error:", e);
                setCustomerSearchResults([]);
            } finally {
                setIsSearchingCustomer(false);
            }
        }, 350);
        return () => clearTimeout(timer);
    }, [customerQuery]);

    
    useEffect(() => {
        if (items.length === 0) return;
        
        let changed = false;
        const updatedItems = items.map(item => {
            if (item.isCustom || item.customPrice !== undefined || isPlcOrVsd(item.category)) return item; // Custom products and PLC/VSD items keep their manual price
            
            const isReady = item.stockStatus === 'READY';
            const stockStatus: 'READY' | 'INDENT' = isReady ? 'READY' : 'INDENT';
            const priceInfo = getPriceInfo(item.price, item.category, isReady ? 100 : 0, item.brand || null, false, item.sku, item.name);
            
            const newFinal = priceInfo.discountedPriceWithPPN;
            const newOriginal = priceInfo.hasDiscount ? priceInfo.originalPriceWithPPN : undefined;
            const newHasDiscount = priceInfo.hasDiscount;
            const newIsCustomerDiscount = priceInfo.isCustomerDiscount;

            let nextD1 = item.salesDiscount1;
            let nextD2 = item.salesDiscount2;

            // Untuk Sales/Admin: sinkronkan diskon produk SKU jika belum diubah manual di sesi ini
            if (isSalesUser && !item.isManualDiscount) {
                const defDisc = getDefaultCategorySalesDiscount(item.category, stockStatus);
                const resolved = resolveSalesProductDiscount(
                    item.price,
                    item.sku,
                    stockStatus,
                    defDisc.d1,
                    defDisc.d2,
                    productDiscounts
                );
                if (resolved.promoApplied) {
                    nextD1 = resolved.d1;
                    nextD2 = resolved.d2;
                }
            }
            
            if (
                item.finalPrice !== newFinal || 
                item.originalPrice !== newOriginal || 
                item.hasDiscount !== newHasDiscount ||
                item.isCustomerDiscount !== newIsCustomerDiscount ||
                item.salesDiscount1 !== nextD1 ||
                item.salesDiscount2 !== nextD2
            ) {
                changed = true;
                return {
                    ...item,
                    finalPrice: newFinal,
                    originalPrice: newOriginal,
                    hasDiscount: newHasDiscount,
                    isCustomerDiscount: newIsCustomerDiscount,
                    salesDiscount1: nextD1,
                    salesDiscount2: nextD2
                };
            }
            return item;
        });
        
        if (changed) {
            setItems(updatedItems);
        }
    }, [customerDiscount, categoryMappings, discountRules, getPriceInfo, productDiscounts, userRole]);

    // Persist items to localStorage on every change
    useEffect(() => {
        try {
            localStorage.setItem('bulk-order-items', JSON.stringify(items));
        } catch {
            // ignore quota errors
        }
    }, [items]);

    // Close suggestions on click outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
                setShowSuggestions(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    // Debounced search for suggestions
    useEffect(() => {
        if (debounceRef.current) clearTimeout(debounceRef.current);

        const hasMinQuery = skuInput.trim().length >= 2;

        if (hasMinQuery) {
            setIsSearchingSuggestions(true);
            debounceRef.current = setTimeout(async () => {
                try {
                    const results = await searchBulkProducts({
                        query: skuInput,
                        category: "all",
                        stockFilter: "all",
                    });
                    setSuggestions(results);
                    setShowSuggestions(true);
                } catch (error) {
                    console.error("Suggestion error:", error);
                } finally {
                    setIsSearchingSuggestions(false);
                }
            }, 300);
        } else {
            setSuggestions([]);
            setShowSuggestions(false);
        }

        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
        };
    }, [skuInput]);

    const handleSkuSearch = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!skuInput.trim()) return;
        await addProductBySku(skuInput);
    };

    // Fetch categories on mount
    useEffect(() => {
        getBulkOrderCategories().then(setCategories).catch(console.error);
    }, []);

    // Debounced search for replace modal
    useEffect(() => {
        if (replaceDebounceRef.current) clearTimeout(replaceDebounceRef.current);

        const hasMinQuery = replaceInput.trim().length >= 2 || replaceCategory !== 'all' || replacePole !== '' || replaceAmpere !== '' || replaceKa !== '';

        if (hasMinQuery) {
            setIsSearchingReplace(true);
            replaceDebounceRef.current = setTimeout(async () => {
                try {
                    const [results, specs] = await Promise.all([
                        searchBulkProducts({
                            query: replaceInput,
                            category: replaceCategory,
                            stockFilter: replaceStock,
                            pole: replacePole || undefined,
                            ampere: replaceAmpere || undefined,
                            breakingCapacity: replaceKa || undefined
                        }),
                        getProductSpecFilters({
                            query: replaceInput,
                            category: replaceCategory,
                        })
                    ]);
                    setReplaceSuggestions(results);
                    setAvailableSpecs(specs);
                } catch (error) {
                    console.error("Replace suggestion error:", error);
                } finally {
                    setIsSearchingReplace(false);
                }
            }, 300);
        } else {
            setReplaceSuggestions([]);
            setAvailableSpecs({ poles: [], amperes: [], breakingCapacities: [] });
        }

        return () => {
            if (replaceDebounceRef.current) clearTimeout(replaceDebounceRef.current);
        };
    }, [replaceInput, replaceCategory, replacePole, replaceAmpere, replaceKa, replaceStock]);

    const handleSuggestionClick = (suggestion: BulkOrderProduct) => {
        setShowSuggestions(false);
        setSkuInput("");
        addItemToList(suggestion, 1);
    };

    const addProductBySku = async (sku: string) => {
        setIsSearching(true);
        setShowSuggestions(false);
        try {
            const product = await searchProductBySku(sku);
            if (product) {
                addItemToList(product, 1);
                setSkuInput("");
            } else {
                // Open custom product modal with the searched SKU
                setCustomProduct({
                    sku: sku,
                    name: "",
                    price: 0,
                    qty: 1
                });
                setIsCustomModalOpen(true);
            }
        } catch (error) {
            console.error(error);
            alert("Error mencari produk");
        } finally {
            setIsSearching(false);
        }
    };

    const handleAddCustomProduct = () => {
        if (!customProduct.sku || !customProduct.name || customProduct.price <= 0) {
            alert("Mohon lengkapi data produk (SKU, Nama, dan Harga harus valid)");
            return;
        }

        const product: BulkOrderProduct = {
            id: `custom-${Date.now()}`,
            sku: customProduct.sku,
            name: customProduct.name,
            price: customProduct.price,
            image: null,
            availableToSell: 0,
            brand: "Custom",
            category: "Custom",
            isValid: true
        };

        addItemToList(product, customProduct.qty, true);
        setIsCustomModalOpen(false);
        setSkuInput("");
    };

    const addItemToList = (product: BulkOrderProduct, qty: number, isCustom: boolean = false, isNotFound: boolean = false) => {
        const stock = Number(product.availableToSell || 0);

        // Ready Price (Stock > 0)
        const readyPriceInfo = getPriceInfo(product.price, product.category, 100, product.brand || null, false, product.sku, product.name);
        // Indent Price (Stock = 0)
        const indentPriceInfo = getPriceInfo(product.price, product.category, 0, product.brand || null, false, product.sku, product.name);

        setItems(prev => {
            const newItems = prev.map(item => ({ ...item }));
            const itemsToAdd: BulkItem[] = [];

            const createItem = (
                type: 'READY' | 'INDENT',
                quantity: number,
                pInfo: ReturnType<typeof getPriceInfo>
            ): BulkItem => {
                const discounts = getInitialSalesDiscount(product.category, type, product.sku, product.price);
                const isPlcVsd = isPlcOrVsd(product.category);
                return {
                    ...product,
                    qty: quantity,
                    finalPrice: isPlcVsd ? 0 : pInfo.discountedPriceWithPPN,
                    originalPrice: isPlcVsd ? undefined : (pInfo.hasDiscount ? pInfo.originalPriceWithPPN : undefined),
                    hasDiscount: isPlcVsd ? false : pInfo.hasDiscount,
                    isCustomerDiscount: isPlcVsd ? false : pInfo.isCustomerDiscount,
                    stockStatus: type,
                    customId: `${product.id}-${type}`,
                    isCustom,
                    salesDiscount1: userRole === 'SALES' ? discounts.d1 : undefined,
                    salesDiscount2: userRole === 'SALES' ? discounts.d2 : undefined,
                    customPrice: undefined
                };
            };

            if (isCustom) {
                const customId = isNotFound ? `not-found-${product.sku}` : `custom-${product.sku}`;
                const existingIdx = newItems.findIndex(p => p.customId === customId);
                if (existingIdx > -1) {
                    newItems[existingIdx] = { ...newItems[existingIdx], qty: newItems[existingIdx].qty + qty };
                } else {
                    const customDiscounts = getInitialSalesDiscount(product.category, 'INDENT');
                    itemsToAdd.push({
                        ...product,
                        qty,
                        finalPrice: Math.ceil((product.price * 1.11) / 1000) * 1000,
                        hasDiscount: false,
                        stockStatus: 'INDENT',
                        customId,
                        isCustom: true,
                        isNotFound,
                        salesDiscount1: userRole === 'SALES' ? customDiscounts.d1 : undefined,
                        salesDiscount2: userRole === 'SALES' ? customDiscounts.d2 : undefined
                    });
                }
            } else if (mergeAll) {
                // MERGE ALL MODE: gabung READY + INDENT jadi 1 baris tanpa pemisahan
                const mergeId = `${product.id}-MERGE`;
                const existingMergeIdx = newItems.findIndex(p => p.customId === mergeId);
                if (existingMergeIdx > -1) {
                    newItems[existingMergeIdx] = { ...newItems[existingMergeIdx], qty: newItems[existingMergeIdx].qty + qty };
                } else {
                    // Hapus baris READY/INDENT lama jika ada (ketika user toggle merge saat sudah ada item)
                    const mergeStockStatus: 'READY' | 'INDENT' = stock > 0 ? 'READY' : 'INDENT';
                    const discounts = getInitialSalesDiscount(product.category, mergeStockStatus, product.sku, product.price);
                    const isPlcVsd = isPlcOrVsd(product.category);
                    const pInfo = stock > 0 ? readyPriceInfo : indentPriceInfo;
                    itemsToAdd.push({
                        ...product,
                        qty,
                        finalPrice: isPlcVsd ? 0 : pInfo.discountedPriceWithPPN,
                        originalPrice: isPlcVsd ? undefined : (pInfo.hasDiscount ? pInfo.originalPriceWithPPN : undefined),
                        hasDiscount: isPlcVsd ? false : pInfo.hasDiscount,
                        isCustomerDiscount: isPlcVsd ? false : pInfo.isCustomerDiscount,
                        stockStatus: mergeStockStatus,
                        customId: mergeId,
                        isCustom: false,
                        salesDiscount1: userRole === 'SALES' ? discounts.d1 : undefined,
                        salesDiscount2: userRole === 'SALES' ? discounts.d2 : undefined,
                        customPrice: undefined
                    });
                }
            } else {
                let remainingQty = qty;

                if (stock > 0) {
                    const existingReadyIdx = newItems.findIndex(p => p.customId === `${product.id}-READY`);
                    const currentListReadyQty = existingReadyIdx > -1 ? newItems[existingReadyIdx].qty : 0;
                    const availableForReady = Math.max(0, stock - currentListReadyQty);

                    if (availableForReady > 0) {
                        const toAddReady = Math.min(remainingQty, availableForReady);
                        if (existingReadyIdx > -1) {
                            newItems[existingReadyIdx] = { ...newItems[existingReadyIdx], qty: newItems[existingReadyIdx].qty + toAddReady };
                        } else {
                            itemsToAdd.push(createItem('READY', toAddReady, readyPriceInfo));
                        }
                        remainingQty -= toAddReady;
                    }
                }

                if (remainingQty > 0) {
                    const existingIndentIdx = newItems.findIndex(p => p.customId === `${product.id}-INDENT`);
                    if (existingIndentIdx > -1) {
                        newItems[existingIndentIdx] = { ...newItems[existingIndentIdx], qty: newItems[existingIndentIdx].qty + remainingQty };
                    } else {
                        itemsToAdd.push(createItem('INDENT', remainingQty, indentPriceInfo));
                    }
                }
            }

            return [...newItems, ...itemsToAdd];
        });
    };

    const replaceItemInList = (targetCustomId: string, product: BulkOrderProduct, qty: number) => {
        const stock = Number(product.availableToSell || 0);

        // Ready Price (Stock > 0)
        const readyPriceInfo = getPriceInfo(product.price, product.category, 100, product.brand || null, false, product.sku, product.name);
        // Indent Price (Stock = 0)
        const indentPriceInfo = getPriceInfo(product.price, product.category, 0, product.brand || null, false, product.sku, product.name);

        setItems(prev => {
            const targetIndex = prev.findIndex(item => item.customId === targetCustomId);
            if (targetIndex === -1) return prev;

            const createItem = (
                type: 'READY' | 'INDENT',
                quantity: number,
                pInfo: ReturnType<typeof getPriceInfo>
            ): BulkItem => {
                const discounts = getInitialSalesDiscount(product.category, type, product.sku, product.price);
                const isPlcVsd = isPlcOrVsd(product.category);
                return {
                    ...product,
                    qty: quantity,
                    finalPrice: isPlcVsd ? 0 : pInfo.discountedPriceWithPPN,
                    originalPrice: isPlcVsd ? undefined : (pInfo.hasDiscount ? pInfo.originalPriceWithPPN : undefined),
                    hasDiscount: isPlcVsd ? false : pInfo.hasDiscount,
                    isCustomerDiscount: isPlcVsd ? false : pInfo.isCustomerDiscount,
                    stockStatus: type,
                    customId: `${product.id}-${type}`,
                    isCustom: false,
                    salesDiscount1: userRole === 'SALES' ? discounts.d1 : undefined,
                    salesDiscount2: userRole === 'SALES' ? discounts.d2 : undefined,
                    customPrice: undefined
                };
            };

            const replacementItems: BulkItem[] = [];

            if (mergeAll) {
                const mergeId = `${product.id}-MERGE`;
                const mergeStockStatus: 'READY' | 'INDENT' = stock > 0 ? 'READY' : 'INDENT';
                const discounts = getInitialSalesDiscount(product.category, mergeStockStatus, product.sku, product.price);
                const isPlcVsd = isPlcOrVsd(product.category);
                const pInfo = stock > 0 ? readyPriceInfo : indentPriceInfo;
                replacementItems.push({
                    ...product,
                    qty,
                    finalPrice: isPlcVsd ? 0 : pInfo.discountedPriceWithPPN,
                    originalPrice: isPlcVsd ? undefined : (pInfo.hasDiscount ? pInfo.originalPriceWithPPN : undefined),
                    hasDiscount: isPlcVsd ? false : pInfo.hasDiscount,
                    isCustomerDiscount: isPlcVsd ? false : pInfo.isCustomerDiscount,
                    stockStatus: mergeStockStatus,
                    customId: mergeId,
                    isCustom: false,
                    salesDiscount1: userRole === 'SALES' ? discounts.d1 : undefined,
                    salesDiscount2: userRole === 'SALES' ? discounts.d2 : undefined,
                    customPrice: undefined
                });
            } else {
                let remainingQty = qty;

                if (stock > 0) {
                    const toAddReady = Math.min(remainingQty, stock);
                    replacementItems.push(createItem('READY', toAddReady, readyPriceInfo));
                    remainingQty -= toAddReady;
                }

                if (remainingQty > 0) {
                    replacementItems.push(createItem('INDENT', remainingQty, indentPriceInfo));
                }
            }

            const newItems = [...prev];
            newItems.splice(targetIndex, 1, ...replacementItems);
            return newItems;
        });
    };

    const handleReplaceSuggestionClick = (suggestion: BulkOrderProduct) => {
        if (!replaceState.customId) return;
        
        // Find the old item to keep its quantity
        const oldItem = items.find(i => i.customId === replaceState.customId);
        const qtyToKeep = oldItem ? oldItem.qty : 1;

        // Replace item IN-PLACE at exact index position (preserves order)
        replaceItemInList(replaceState.customId, suggestion, qtyToKeep);

        // Close and reset
        setReplaceState({ isOpen: false, customId: null });
        setReplaceInput("");
        setReplaceSuggestions([]);
    };

    const removeItem = (id: string) => {
        setItems(prev => prev.filter(item => item.customId !== id));
    };

    const confirmRemoveItem = () => {
        if (!itemToDelete) return;
        setItems(prev => prev.filter(item => item.customId !== itemToDelete.id));
        toast.success(`Produk ${itemToDelete.sku} telah dihapus`);
        setItemToDelete(null);
    };

    const clearAll = () => {
        setItems([]);
    };

    const handleProcessPaste = async () => {
        if (!pasteContent.trim()) return;
        setIsProcessingPaste(true);
        
        const rawLines = pasteContent.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
        if (rawLines.length === 0) {
            setIsProcessingPaste(false);
            return;
        }
        
        const skuMap = new Map<string, { qty: number, originalSku: string }>();
        rawLines.forEach(line => {
            const parts = line.trim().split(/\s+/);
            let skuRaw: string;
            let qty: number;
            if (parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1])) {
                qty = parseInt(parts[parts.length - 1], 10);
                skuRaw = parts.slice(0, -1).join(' ');
            } else {
                qty = 1;
                skuRaw = line.trim();
            }
            if (!skuRaw) return;
            const cleanSku = skuRaw.toLowerCase();
            const existing = skuMap.get(cleanSku);
            if (existing) {
                skuMap.set(cleanSku, { ...existing, qty: existing.qty + qty });
            } else {
                skuMap.set(cleanSku, { qty, originalSku: skuRaw });
            }
        });
        
        const uniqueSkus = Array.from(skuMap.keys());
        
        try {
            const products = await searchProductsBySkus(uniqueSkus);
            
            uniqueSkus.forEach(sku => {
                const mapData = skuMap.get(sku)!;
                const product = products.find(p => p.sku.toLowerCase() === sku);
                
                if (product) {
                    addItemToList(product, mapData.qty);
                } else {
                    const notFoundProduct: BulkOrderProduct = {
                        id: `not-found-${Date.now()}-${sku}`,
                        sku: mapData.originalSku,
                        name: "Tidak Ditemukan",
                        price: 0,
                        image: null,
                        availableToSell: 0,
                        brand: "-",
                        category: "Not Found",
                        isValid: false
                    };
                    addItemToList(notFoundProduct, mapData.qty, true, true);
                }
            });
            
            setPasteContent("");
            setActiveTab('search');
        } catch (error) {
            console.error("Paste error", error);
            alert("Terjadi kesalahan saat memproses SKU.");
        } finally {
            setIsProcessingPaste(false);
        }
    };

    const handleCreateAccurateSq = async () => {
        if (items.length === 0) return;
        setIsCreatingAccurateSq(true);
        try {
            if (!selectedCustomer) {
                alert("Silakan pilih Pelanggan terlebih dahulu sebelum membuat Penawaran Accurate.");
                setIsCreatingAccurateSq(false);
                return;
            }

            // Validasi harga produk: cegah pengiriman produk tanpa harga (masih kosong / Rp 0) ke Accurate
            const zeroPriceItems = items.filter(i => {
                const p = getItemBasePrice(i);
                return !p || p <= 0;
            });
            if (zeroPriceItems.length > 0) {
                const zeroSkus = zeroPriceItems.map(i => i.sku).join(", ");
                alert(`Harga untuk produk berikut belum diisi (masih kosong / Rp 0):\n${zeroSkus}\n\nSilakan masukkan harga terlebih dahulu pada tabel pesanan.`);
                setIsCreatingAccurateSq(false);
                return;
            }

            const customerInfo = {
                name: selectedCustomer.company || selectedCustomer.name,
                address: selectedCustomer.address || '',
                customer: selectedCustomer
            };
            
            const res = await createSalesQuotationAccurate(items.map(i => {
                const basePrice = getItemBasePrice(i);
                const d1 = i.salesDiscount1 || 0;
                const d2 = i.salesDiscount2 || 0;
                const combinedDiscount = 1 - (1 - d1 / 100) * (1 - d2 / 100);
                const discountedPrice = basePrice - (basePrice * combinedDiscount);

                // Sembunyikan diskon: kirim harga akhir sebagai harga dasar, tanpa kolom diskon
                if (hideDiscountInAccurate) {
                    return {
                        productSku: i.sku,
                        productName: i.name,
                        price: Math.round(discountedPrice),
                        basePrice: Math.round(discountedPrice),
                        quantity: i.qty,
                        isAvailable: true, // Send all items
                        detailNotes: i.stockStatus === 'READY' ? 'STOCK' : 'NO STOCK',
                        discountStr: undefined,
                        useTax1: true
                    };
                }

                let itemDiscStr = undefined;
                if (d1 > 0 && d2 > 0) {
                     itemDiscStr = `${d1}+${d2}`;
                } else if (d1 > 0) {
                     itemDiscStr = `${d1}`;
                } else if (d2 > 0) {
                     itemDiscStr = `${d2}`;
                }
                return {
                    productSku: i.sku,
                    productName: i.name,
                    price: discountedPrice,
                    basePrice: basePrice,
                    quantity: i.qty,
                    isAvailable: true, // Send all items
                    detailNotes: i.stockStatus === 'READY' ? 'STOCK' : 'NO STOCK',
                    discountStr: itemDiscStr,
                    useTax1: true
                };
            }), customerInfo, 0, notes);

            if (res.success) {
                alert(`Berhasil membuat Penawaran di Accurate: ${res.quotationNo}`);
            } else {
                alert(`Terjadi kesalahan: ${res.message}`);
            }
        } catch (error: any) {
            alert(error.message || "Gagal membuat penawaran.");
        } finally {
            setIsCreatingAccurateSq(false);
            fetchNextHsq();
        }
    };

    const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await handleFile(file);
        if (fileInputRef.current) fileInputRef.current.value = "";
    };

    const handleFile = async (file: File) => {
        setIsUploading(true);
        try {
            await new Promise<void>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = (evt) => {
                    try {
                        const bstr = evt.target?.result;
                        const wb = XLSX.read(bstr, { type: 'binary' });
                        const wsname = wb.SheetNames[0];
                        const ws = wb.Sheets[wsname];
                        const data = XLSX.utils.sheet_to_json(ws) as any[];

                        const skuMap = new Map<string, { qty: number, originalSku: string }>();
                        
                        data.forEach(row => {
                            const sku = row['SKU'] || row['sku'];
                            let qty = parseInt(row['QTY'] || row['qty']);
                            if (isNaN(qty)) qty = 1;
                            
                            if (sku) {
                                const cleanSku = String(sku).trim();
                                if (cleanSku) {
                                    const lowerSku = cleanSku.toLowerCase();
                                    const existing = skuMap.get(lowerSku);
                                    if (existing) {
                                        skuMap.set(lowerSku, { ...existing, qty: existing.qty + qty });
                                    } else {
                                        skuMap.set(lowerSku, { qty: qty, originalSku: cleanSku });
                                    }
                                }
                            }
                        });

                        const skusToFetch = Array.from(skuMap.keys());
                        processFoundSkus(skusToFetch, skuMap);
                        resolve();
                    } catch (err) {
                        reject(err);
                    }
                };
                reader.onerror = reject;
                reader.readAsBinaryString(file);
            });
        } catch (error) {
            console.error("Error processing Excel:", error);
            alert("Gagal memproses file Excel.");
        } finally {
            setIsUploading(false);
        }
    };

    const onDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const onDragLeave = () => {
        setIsDragging(false);
    };

    const onDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files[0];
        if (file && (file.name.endsWith('.xlsx') || file.name.endsWith('.xls') || file.name.endsWith('.csv'))) {
            await handleFile(file);
        } else {
            alert("Mohon masukkan file Excel (.xlsx, .xls, atau .csv)");
        }
    };

    const processFoundSkus = async (skusToFetch: string[], skuMap: Map<string, { qty: number, originalSku: string }>) => {
        if (skusToFetch.length === 0) {
            alert("Tidak ada SKU valid ditemukan di file.");
            return;
        }

        const products = await searchProductsBySkus(skusToFetch);

        let addedCount = 0;
        skusToFetch.forEach(sku => {
            const mapData = skuMap.get(sku)!;
            const product = products.find(p => p.sku.toLowerCase() === sku);
            
            if (product) {
                addItemToList(product, mapData.qty);
                addedCount++;
            } else {
                const notFoundProduct: BulkOrderProduct = {
                    id: `not-found-${Date.now()}-${sku}`,
                    sku: mapData.originalSku,
                    name: "Tidak Ditemukan",
                    price: 0,
                    image: null,
                    availableToSell: 0,
                    brand: "-",
                    category: "Not Found",
                    isValid: false
                };
                addItemToList(notFoundProduct, mapData.qty, true, true);
            }
        });

        if (addedCount === 0) {
            alert("Tidak ada produk yang cocok dengan SKU di database.");
        } else {
            alert(`Berhasil impor ${addedCount} produk yang ditemukan.`);
        }
    };

    const downloadTemplate = () => {
        const ws = XLSX.utils.json_to_sheet([
            { SKU: "3VJ10... (Contoh)", QTY: 10 },
            { SKU: "3VJ11... (Contoh)", QTY: 5 },
        ]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Template");
        XLSX.writeFile(wb, "bulk-order-hokiindoshop.xlsx");
    };

    const downloadResult = () => {
        const rows = items.map(item => {
            const unitPrice = getItemBasePrice(item);
            const d1 = item.salesDiscount1 || 0;
            const d2 = item.salesDiscount2 || 0;
            const combined = userRole === 'SALES' ? (1 - (1 - d1/100) * (1 - d2/100)) : 0;
            const discountedPrice = userRole === 'SALES' ? Math.round(unitPrice * (1 - combined)) : unitPrice;
            return {
                "Nama Produk": item.name,
                "SKU": item.sku,
                "Brand": item.brand || "",
                "Status Stok": item.stockStatus === 'READY' ? "Ready Stock" : item.stockStatus === 'INDENT' ? "Indent" : "Ready Stock",
                "Harga Satuan (Rp)": unitPrice,
                "QTY": item.qty,
                "Subtotal (Rp)": discountedPrice * item.qty,
            };
        });

        rows.push({
            "Nama Produk": "",
            "SKU": "",
            "Brand": "",
            "Status Stok": "",
            "Harga Satuan (Rp)": 0,
            "QTY": 0,
            "Subtotal (Rp)": 0,
        });
        rows.push({
            "Nama Produk": "TOTAL ESTIMASI (Termasuk PPN)",
            "SKU": "",
            "Brand": "",
            "Status Stok": "",
            "Harga Satuan (Rp)": 0,
            "QTY": 0,
            "Subtotal (Rp)": totalAmount,
        });

        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Bulk Order");
        XLSX.writeFile(wb, `bulk-order-hasil-${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    const updateQty = (id: string, delta: number) => {
        setItems(prev => {
            const item = prev.find(i => i.customId === id);
            if (!item) return prev;

            if (item.isCustom) {
                return prev.map(i => i.customId === id ? { ...i, qty: Math.max(1, i.qty + delta) } : i);
            }

            // MERGE ALL MODE: langsung update qty saja tanpa pemisahan
            if (mergeAll || id.endsWith('-MERGE')) {
                return prev.map(i => i.customId === id ? { ...i, qty: Math.max(1, i.qty + delta) } : i);
            }

            const baseId = item.id;
            const relatedItems = prev.filter(i => i.id === baseId && !i.isCustom);
            const currentTotalQty = relatedItems.reduce((sum, i) => sum + i.qty, 0);
            const newTotalQty = Math.max(1, currentTotalQty + delta);

            if (newTotalQty === currentTotalQty) return prev;

            const stock = item.availableToSell;
            const newReadyQty = Math.min(newTotalQty, stock);
            const newIndentQty = newTotalQty - newReadyQty;

            const newItems = [...prev];

            const readyId = `${baseId}-READY`;
            const readyIdx = newItems.findIndex(i => i.customId === readyId);
            if (newReadyQty > 0) {
                if (readyIdx > -1) {
                    newItems[readyIdx] = { ...newItems[readyIdx], qty: newReadyQty };
                } else {
                    const readyPriceInfo = getPriceInfo(item.price, item.category, 100, item.brand || null, false, item.sku, item.name);
                    const readyDiscounts = getInitialSalesDiscount(item.category, 'READY', item.sku, item.price);
                    const isPlcVsd = isPlcOrVsd(item.category);
                    const newItem: BulkItem = {
                        ...item,
                        qty: newReadyQty,
                        finalPrice: isPlcVsd ? (item.customPrice || 0) : readyPriceInfo.discountedPriceWithPPN,
                        originalPrice: isPlcVsd ? undefined : (readyPriceInfo.hasDiscount ? readyPriceInfo.originalPriceWithPPN : undefined),
                        hasDiscount: isPlcVsd ? false : readyPriceInfo.hasDiscount,
                        isCustomerDiscount: isPlcVsd ? false : readyPriceInfo.isCustomerDiscount,
                        stockStatus: 'READY',
                        customId: readyId,
                        salesDiscount1: userRole === 'SALES' ? readyDiscounts.d1 : undefined,
                        salesDiscount2: userRole === 'SALES' ? readyDiscounts.d2 : undefined,
                        customPrice: item.customPrice
                    };
                    const insertIdx = newItems.findIndex(i => i.id === baseId);
                    newItems.splice(insertIdx > -1 ? insertIdx : newItems.length, 0, newItem);
                }
            } else if (readyIdx > -1) {
                newItems.splice(readyIdx, 1);
            }

            const indentId = `${baseId}-INDENT`;
            const indentIdx = newItems.findIndex(i => i.customId === indentId);
            if (newIndentQty > 0) {
                if (indentIdx > -1) {
                    newItems[indentIdx] = { ...newItems[indentIdx], qty: newIndentQty };
                } else {
                    const indentPriceInfo = getPriceInfo(item.price, item.category, 0, item.brand || null, false, item.sku, item.name);
                    const indentDiscounts = getInitialSalesDiscount(item.category, 'INDENT', item.sku, item.price);
                    const isPlcVsd = isPlcOrVsd(item.category);
                    const newItem: BulkItem = {
                        ...item,
                        qty: newIndentQty,
                        finalPrice: isPlcVsd ? (item.customPrice || 0) : indentPriceInfo.discountedPriceWithPPN,
                        originalPrice: isPlcVsd ? undefined : (indentPriceInfo.hasDiscount ? indentPriceInfo.originalPriceWithPPN : undefined),
                        hasDiscount: isPlcVsd ? false : indentPriceInfo.hasDiscount,
                        isCustomerDiscount: isPlcVsd ? false : indentPriceInfo.isCustomerDiscount,
                        stockStatus: 'INDENT',
                        customId: indentId,
                        salesDiscount1: userRole === 'SALES' ? indentDiscounts.d1 : undefined,
                        salesDiscount2: userRole === 'SALES' ? indentDiscounts.d2 : undefined,
                        customPrice: item.customPrice
                    };
                    const rIdx = newItems.findIndex(i => i.customId === readyId);
                    newItems.splice(rIdx > -1 ? rIdx + 1 : newItems.length, 0, newItem);
                }
            } else if (indentIdx > -1) {
                newItems.splice(indentIdx, 1);
            }

            return newItems;
        });
    };

    const prepareQuotationExportData = (): QuotationExportData => {
        const isSales = userRole === 'SALES';
        let grossSubTotal = 0;
        let totalDiscountVal = 0;

        const mappedItems = items.filter(i => !i.isNotFound).map(item => {
            const basePrice = isSales ? getItemBasePrice(item) : item.finalPrice;
            const d1 = item.salesDiscount1 || 0;
            const d2 = item.salesDiscount2 || 0;

            let itemDiscStr = "-";
            if (d1 > 0 && d2 > 0) itemDiscStr = `${d1}+${d2}%`;
            else if (d1 > 0) itemDiscStr = `${d1}%`;
            else if (d2 > 0) itemDiscStr = `${d2}%`;

            const combinedDiscount = isSales ? (1 - (1 - d1 / 100) * (1 - d2 / 100)) : 0;
            const discountPrice = isSales ? Math.round(basePrice * (1 - combinedDiscount)) : basePrice;
            const lineTotal = discountPrice * item.qty;

            const itemGross = basePrice * item.qty;
            const itemDiscVal = (basePrice - discountPrice) * item.qty;

            grossSubTotal += itemGross;
            totalDiscountVal += itemDiscVal;

            return {
                productSku: item.sku,
                productName: item.name,
                brand: item.brand || "",
                quantity: item.qty,
                price: basePrice,
                salesDiscount1: d1,
                salesDiscount2: d2,
                discountPrice: discountPrice,
                finalPrice: lineTotal,
                stockStatus: item.stockStatus === 'READY' ? 'READY' : 'INDENT',
                note: item.stockStatus === 'READY' ? 'Ready Stock' : 'Indent',
                discountStr: hideDiscountInAccurate ? undefined : itemDiscStr
            };
        });

        const netSubTotal = grossSubTotal - totalDiscountVal;
        const taxAmount = Math.ceil(netSubTotal * 0.11);
        const grandTotal = netSubTotal + taxAmount;

        return {
            quotationNo: `EST-${new Date().getTime()}`,
            createdAt: new Date().toISOString(),
            status: "ESTIMASI",
            title: "PENAWARAN PENJUALAN",
            typeLabel: "Nomor",
            totalAmount: isSales ? grossSubTotal : netSubTotal,
            customerName: selectedCustomer?.name || "Customer",
            clientName: projectName || undefined,
            customerAddress: selectedCustomer?.detail?.address || "-",
            customerPhone: selectedCustomer?.detail?.mobileNo || "-",
            customerAttention: selectedCustomer?.name || "Customer",
            paymentTerm: "Cash Before Delivery",
            subTotal: grossSubTotal,
            discountAmount: totalDiscountVal,
            taxAmount: taxAmount,
            otherFees: 0,
            grandTotal: grandTotal,
            isSales: isSales,
            userRole: userRole,
            items: mappedItems
        };
    };

    const downloadPDF = async () => {
        const zeroPriceItems = items.filter(i => !i.isNotFound && (!getItemBasePrice(i) || getItemBasePrice(i) <= 0));
        if (zeroPriceItems.length > 0) {
            const zeroSkus = zeroPriceItems.map(i => i.sku).join(", ");
            alert(`Harga untuk produk berikut belum diisi (masih kosong / Rp 0):\n${zeroSkus}\n\nSilakan masukkan harga terlebih dahulu pada tabel pesanan sebelum mengunduh PDF.`);
            return;
        }
        const data = prepareQuotationExportData();
        await exportQuotationPDF(data);
    };

    const downloadExcel = async () => {
        const zeroPriceItems = items.filter(i => !i.isNotFound && (!getItemBasePrice(i) || getItemBasePrice(i) <= 0));
        if (zeroPriceItems.length > 0) {
            const zeroSkus = zeroPriceItems.map(i => i.sku).join(", ");
            alert(`Harga untuk produk berikut belum diisi (masih kosong / Rp 0):\n${zeroSkus}\n\nSilakan masukkan harga terlebih dahulu pada tabel pesanan sebelum mengunduh Excel.`);
            return;
        }
        const data = prepareQuotationExportData();
        await exportQuotationExcel(data);
    };

    const handleAddToCart = () => {
        const zeroPriceItems = items.filter(i => !i.isNotFound && (!getItemBasePrice(i) || getItemBasePrice(i) <= 0));
        if (zeroPriceItems.length > 0) {
            const zeroSkus = zeroPriceItems.map(i => i.sku).join(", ");
            alert(`Harga untuk produk berikut belum diisi:\n${zeroSkus}\n\nProduk PLC/VSD memerlukan pengisian harga oleh Sales/Admin terlebih dahulu.`);
            return;
        }
        items.filter(i => !i.isNotFound).forEach(item => {
            let itemName = item.name;
            if (item.isCustom) {
                itemName = `${item.name} (Custom - Menunggu Update Admin)`;
            } else if (item.stockStatus) {
                itemName = `${item.name} (${item.stockStatus === 'READY' ? 'Ready Stock' : 'Indent'})`;
            }

            addItem({
                id: item.customId,
                originalId: item.isCustom ? item.id : item.id,
                sku: item.sku,
                name: itemName,
                brand: item.brand || "",
                price: item.finalPrice,
                originalPrice: item.originalPrice,
                basePrice: item.price,
                category: item.category || null,
                image: item.image,
                availableToSell: item.availableToSell,
                stockStatus: item.stockStatus
            }, item.qty);
        });
        router.push("/keranjang");
    };

    const totalAmount = items.reduce((sum, item) => {
        const basePrice = getItemBasePrice(item);
        const d1 = item.salesDiscount1 || 0;
        const d2 = item.salesDiscount2 || 0;
        const combined = 1 - (1 - d1/100) * (1 - d2/100);
        const discountedPrice = basePrice - (basePrice * combined);
        return sum + (discountedPrice * item.qty);
    }, 0);
    const totalQty = items.reduce((sum, item) => sum + item.qty, 0);

    return (
        <div className="flex flex-col lg:flex-row lg:flex-wrap gap-y-4 gap-x-6 items-start">

            {/* ── SALES COMMAND BAR ── */}
            {userRole === 'SALES' && (
                <div className="w-full bg-gradient-to-r from-red-700 via-red-600 to-red-700 rounded-xl p-3.5 shadow-lg border border-red-800/40">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">

                        {/* Customer Selector */}
                        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                            <span className="text-[10px] font-bold text-red-200 uppercase tracking-widest whitespace-nowrap flex-shrink-0">Pelanggan</span>
                            {selectedCustomer ? (
                                <div className="flex items-center gap-2 bg-white border border-white/80 rounded-lg px-3 py-1.5 flex-1 min-w-0 shadow-xs">
                                    <div className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" />
                                    <div className="flex-1 min-w-0">
                                        <p className="text-xs font-bold text-gray-900 truncate leading-tight">{selectedCustomer.company || selectedCustomer.name}</p>
                                        {selectedCustomer.accurateCustomerCode && (
                                            <p className="text-[10px] text-gray-500 truncate leading-tight">{selectedCustomer.accurateCustomerCode}</p>
                                        )}
                                    </div>
                                    <button onClick={() => setSelectedCustomer(null)} className="ml-auto text-gray-400 hover:text-red-600 hover:bg-red-50 flex-shrink-0 transition-colors p-1 rounded-full">
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            ) : (
                                <div className="relative flex-1 min-w-[180px]">
                                    <Input
                                        placeholder="Cari nama / kode pelanggan..."
                                        value={customerQuery}
                                        onChange={(e) => setCustomerQuery(e.target.value)}
                                        className="h-8 text-xs bg-white border-white/80 text-gray-900 placeholder:text-gray-400 focus-visible:ring-white focus-visible:border-white rounded-lg shadow-sm"
                                    />
                                    {!customerQuery && (
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-amber-400 font-semibold pointer-events-none">Wajib ⚠</span>
                                    )}
                                    {customerQuery.trim().length >= 2 && (
                                        <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-2xl max-h-52 overflow-y-auto">
                                            {isSearchingCustomer ? (
                                                <div className="p-3 text-center text-xs text-gray-400">Mencari...</div>
                                            ) : customerSearchResults.length > 0 ? (
                                                customerSearchResults.map(c => (
                                                    <div
                                                        key={c.id}
                                                        onClick={() => { setSelectedCustomer(c); setCustomerQuery(""); setCustomerSearchResults([]); }}
                                                        className="p-2.5 hover:bg-blue-50 cursor-pointer text-xs border-b border-gray-100 last:border-0 transition-colors"
                                                    >
                                                        <p className="font-bold text-gray-900">{c.company || c.name}</p>
                                                        <p className="text-[10px] text-gray-500 mt-0.5">{c.accurateCustomerCode} · {c.name}</p>
                                                    </div>
                                                ))
                                            ) : (
                                                <div className="p-3 text-center text-xs text-gray-400">Tidak ditemukan</div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>



                        {/* Divider */}
                        <div className="hidden lg:block w-px h-7 bg-red-500/40 flex-shrink-0" />

                        {/* SQ Number */}
                        <div className="flex items-center gap-2 flex-shrink-0">
                            <span className="text-[10px] font-bold text-red-200 uppercase tracking-widest whitespace-nowrap">No. SQ</span>
                            <div className="font-mono text-sm font-bold text-white bg-red-800/50 border border-red-500/40 px-3 py-1 rounded-lg whitespace-nowrap min-w-[110px] text-center">
                                {isSyncingHsq ? <span className="text-red-300 text-xs">Syncing...</span> : (nextHsqNo || <span className="text-red-300 text-xs">—</span>)}
                            </div>
                            <button
                                onClick={fetchNextHsq}
                                disabled={isSyncingHsq}
                                className="text-red-200 hover:text-white hover:bg-red-800/60 p-1.5 rounded-lg transition-colors disabled:opacity-40"
                                title="Sync No. SQ"
                            >
                                <RotateCcw className={`w-3.5 h-3.5 ${isSyncingHsq ? 'animate-spin' : ''}`} />
                            </button>
                        </div>

                        {/* Divider */}
                        <div className="hidden lg:block w-px h-7 bg-red-500/40 flex-shrink-0" />

                        {/* Toggles */}
                        <div className="flex items-center gap-4 flex-shrink-0">
                            <label className="flex items-center gap-2 cursor-pointer group select-none">
                                <input
                                    type="checkbox"
                                    id="cmdHideDiscount"
                                    checked={hideDiscountInAccurate}
                                    onChange={(e) => setHideDiscountInAccurate(e.target.checked)}
                                    className="w-4 h-4 accent-white cursor-pointer rounded"
                                />
                                <span className="text-[11px] font-medium text-red-100 group-hover:text-white transition-colors whitespace-nowrap">Sembunyikan Diskon</span>
                            </label>
                        </div>
                    </div>
                </div>
            )}

            <div className="flex-1 space-y-4 w-full min-w-0">
                {userRole !== 'SALES' && (
                <div className="bg-blue-50/50 border border-blue-100/50 rounded-lg py-2 px-3 flex items-center gap-2 text-xs text-blue-800">
                    <AlertCircle className="w-3.5 h-3.5 text-blue-500 flex-shrink-0" />
                    <p>
                        <span className="font-semibold mr-1">Tips:</span>
                        Cari produk satu per satu, copy-paste list SKU, atau unggah Excel di panel samping. Produk dengan stok terbatas otomatis dipisah (Ready/Indent).
                    </p>
                </div>
                )}
                
                {false && (
                    <div className="mb-3 relative">
                        <Label className="text-[10px] text-red-500 font-bold mb-1 block">Pelanggan (Wajib diisi)</Label>
                        {selectedCustomer ? (
                            <div className="flex items-center justify-between p-2 bg-gray-50 border border-gray-200 rounded text-xs">
                                <div>
                                    <p className="font-semibold">{selectedCustomer.company || selectedCustomer.name}</p>
                                    <p className="text-gray-500 text-[10px]">{selectedCustomer.accurateCustomerCode || selectedCustomer.phone}</p>
                                </div>
                                <button onClick={() => setSelectedCustomer(null)} className="text-gray-400 hover:text-red-500"><X className="w-4 h-4" /></button>
                            </div>
                        ) : (
                            <div className="relative">
                                <Input
                                    placeholder="Cari nama / kode pelanggan..."
                                    value={customerQuery}
                                    onChange={(e) => setCustomerQuery(e.target.value)}
                                    className="h-8 text-xs bg-white"
                                />
                                {customerQuery.trim().length >= 2 && (
                                    <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                                        {isSearchingCustomer ? (
                                            <div className="p-2 text-center text-xs text-gray-400">Mencari...</div>
                                        ) : customerSearchResults.length > 0 ? (
                                            customerSearchResults.map(c => (
                                                <div
                                                    key={c.id}
                                                    onClick={() => {
                                                        setSelectedCustomer(c);
                                                        setCustomerQuery("");
                                                        setCustomerSearchResults([]);
                                                    }}
                                                    className="p-2 hover:bg-gray-50 cursor-pointer text-xs border-b border-gray-100 last:border-0"
                                                >
                                                    <p className="font-bold">{c.company || c.name}</p>
                                                    <p className="text-[10px] text-gray-500">{c.accurateCustomerCode} - {c.name}</p>
                                                </div>
                                            ))
                                        ) : (
                                            <div className="p-2 text-center text-xs text-gray-400">Tidak ditemukan</div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                        
                        <div className="mt-3 flex items-center gap-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg">
                            <input
                                type="checkbox"
                                id="hideDiscountChk"
                                checked={hideDiscountInAccurate}
                                onChange={(e) => setHideDiscountInAccurate(e.target.checked)}
                                className="w-4 h-4 accent-amber-600 cursor-pointer flex-shrink-0"
                            />
                            <label htmlFor="hideDiscountChk" className="text-[11px] text-amber-800 font-semibold cursor-pointer leading-tight">
                                Sembunyikan Diskon di Accurate
                                <span className="block font-normal text-amber-700/80 mt-0.5">Harga akhir (setelah diskon) dikirim sebagai harga dasar. Kolom diskon di Accurate akan kosong.</span>
                            </label>
                        </div>

                        <div className="mt-2 flex items-center gap-2 p-2.5 bg-purple-50 border border-purple-200 rounded-lg">
                            <input
                                type="checkbox"
                                id="mergeAllChk"
                                checked={mergeAll}
                                onChange={(e) => {
                                    setMergeAll(e.target.checked);
                                    if (items.length > 0) {
                                        toast.info(e.target.checked
                                            ? "Mode Merge All aktif. Produk baru tidak akan dipisah Stock/No Stock."
                                            : "Mode Merge All nonaktif. Produk baru akan dipisah Stock/No Stock seperti biasa."
                                        );
                                    }
                                }}
                                className="w-4 h-4 accent-purple-600 cursor-pointer flex-shrink-0"
                            />
                            <label htmlFor="mergeAllChk" className="text-[11px] text-purple-800 font-semibold cursor-pointer leading-tight">
                                Merge All (Gabung Stock & No Stock)
                                <span className="block font-normal text-purple-700/80 mt-0.5">Produk yang ditambahkan tidak dipisah jadi baris STOCK/NO STOCK — langsung diakumulasi dalam 1 baris.</span>
                            </label>
                        </div>

                        <div className="mt-3 p-3 bg-blue-50/50 border border-blue-200/60 rounded-xl">
                            <div className="flex items-center p-0.5 bg-blue-100/50 rounded-lg w-full mb-3">
                                <button 
                                    className={`flex-1 text-[10px] font-bold py-1 px-2 rounded-md transition-all ${discountTab === 'all' ? 'bg-white text-blue-900 shadow-sm' : 'text-blue-600 hover:text-blue-800'}`}
                                    onClick={() => setDiscountTab('all')}
                                >
                                    Semua Item
                                </button>
                                <button 
                                    className={`flex-1 text-[10px] font-bold py-1 px-2 rounded-md transition-all ${discountTab === 'category' ? 'bg-white text-blue-900 shadow-sm' : 'text-blue-600 hover:text-blue-800'}`}
                                    onClick={() => setDiscountTab('category')}
                                >
                                    Kategori & Stok
                                </button>
                            </div>

                            {discountTab === 'all' ? (
                                <div className="space-y-2">
                                    <Label className="text-[10px] text-blue-800 font-bold block">Set Diskon Masal (Untuk semua item)</Label>
                                    <div className="flex items-center gap-2">
                                        <div className="flex-1 flex items-center bg-white border border-blue-200 rounded overflow-hidden">
                                            <span className="bg-gray-100 text-[10px] font-semibold text-gray-600 px-2 border-r border-gray-200 flex items-center h-8">D1</span>
                                            <Input
                                                type="number"
                                                min="0"
                                                max="100"
                                                value={bulkDisc1 || ""}
                                                onChange={(e) => setBulkDisc1(Number(e.target.value) || 0)}
                                                className="h-8 border-0 rounded-none text-xs focus-visible:ring-0 text-center"
                                                placeholder="30"
                                            />
                                            <span className="pr-2 text-[10px] text-gray-500">%</span>
                                        </div>
                                        <span className="text-gray-400 font-bold">+</span>
                                        <div className="flex-1 flex items-center bg-white border border-blue-200 rounded overflow-hidden">
                                            <span className="bg-gray-100 text-[10px] font-semibold text-gray-600 px-2 border-r border-gray-200 flex items-center h-8">D2</span>
                                            <Input
                                                type="number"
                                                min="0"
                                                max="100"
                                                value={bulkDisc2 || ""}
                                                onChange={(e) => setBulkDisc2(Number(e.target.value) || 0)}
                                                className="h-8 border-0 rounded-none text-xs focus-visible:ring-0 text-center"
                                                placeholder="37"
                                            />
                                            <span className="pr-2 text-[10px] text-gray-500">%</span>
                                        </div>
                                        <Button 
                                            onClick={applyBulkDiscount}
                                            className="h-8 text-xs bg-blue-600 hover:bg-blue-700 px-3 text-white"
                                            disabled={items.length === 0}
                                        >
                                            Terapkan
                                        </Button>
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {/* Low Voltage Section */}
                                    <div className="bg-yellow-50/70 border border-yellow-200/70 rounded-lg p-2.5">
                                        <div className="flex items-center gap-1.5 mb-1.5">
                                            <span className="w-2 h-2 rounded-full bg-yellow-400" />
                                            <Label className="text-[10px] text-yellow-800 font-bold">Low Voltage (Protection)</Label>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            <div>
                                                <span className="text-[9px] font-semibold text-yellow-700 block mb-1">Stock (Ready)</span>
                                                <div className="flex items-center gap-0.5">
                                                    <div className="flex-1 flex items-center bg-white border border-yellow-200 rounded overflow-hidden">
                                                        <span className="bg-gray-50 text-[9px] text-gray-500 px-1 border-r border-gray-100 flex items-center h-7 font-semibold">D1</span>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max="100"
                                                            value={lpStockDisc1 || ""}
                                                            onChange={(e) => setLpStockDisc1(Number(e.target.value) || 0)}
                                                            className="h-7 border-0 rounded-none text-[11px] focus-visible:ring-0 text-center p-0 w-full"
                                                            placeholder="30"
                                                        />
                                                        <span className="pr-1 text-[9px] text-gray-400">%</span>
                                                    </div>
                                                    <span className="text-gray-400 text-[10px] font-bold">+</span>
                                                    <div className="flex-1 flex items-center bg-white border border-yellow-200 rounded overflow-hidden">
                                                        <span className="bg-gray-50 text-[9px] text-gray-500 px-1 border-r border-gray-100 flex items-center h-7 font-semibold">D2</span>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max="100"
                                                            value={lpStockDisc2 || ""}
                                                            onChange={(e) => setLpStockDisc2(Number(e.target.value) || 0)}
                                                            className="h-7 border-0 rounded-none text-[11px] focus-visible:ring-0 text-center p-0 w-full"
                                                            placeholder="37"
                                                        />
                                                        <span className="pr-1 text-[9px] text-gray-400">%</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div>
                                                <span className="text-[9px] font-semibold text-yellow-700 block mb-1">No Stock (Indent)</span>
                                                <div className="flex items-center gap-0.5">
                                                    <div className="flex-1 flex items-center bg-white border border-yellow-200 rounded overflow-hidden">
                                                        <span className="bg-gray-50 text-[9px] text-gray-500 px-1 border-r border-gray-100 flex items-center h-7 font-semibold">D1</span>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max="100"
                                                            value={lpIndentDisc1 || ""}
                                                            onChange={(e) => setLpIndentDisc1(Number(e.target.value) || 0)}
                                                            className="h-7 border-0 rounded-none text-[11px] focus-visible:ring-0 text-center p-0 w-full"
                                                            placeholder="30"
                                                        />
                                                        <span className="pr-1 text-[9px] text-gray-400">%</span>
                                                    </div>
                                                    <span className="text-gray-400 text-[10px] font-bold">+</span>
                                                    <div className="flex-1 flex items-center bg-white border border-yellow-200 rounded overflow-hidden">
                                                        <span className="bg-gray-50 text-[9px] text-gray-500 px-1 border-r border-gray-100 flex items-center h-7 font-semibold">D2</span>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max="100"
                                                            value={lpIndentDisc2 || ""}
                                                            onChange={(e) => setLpIndentDisc2(Number(e.target.value) || 0)}
                                                            className="h-7 border-0 rounded-none text-[11px] focus-visible:ring-0 text-center p-0 w-full"
                                                            placeholder="37"
                                                        />
                                                        <span className="pr-1 text-[9px] text-gray-400">%</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Control Product Section */}
                                    <div className="bg-blue-50/70 border border-blue-200/70 rounded-lg p-2.5">
                                        <div className="flex items-center gap-1.5 mb-1.5">
                                            <span className="w-2 h-2 rounded-full bg-blue-400" />
                                            <Label className="text-[10px] text-blue-800 font-bold">Control Product</Label>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            <div>
                                                <span className="text-[9px] font-semibold text-blue-700 block mb-1">Stock (Ready)</span>
                                                <div className="flex items-center gap-0.5">
                                                    <div className="flex-1 flex items-center bg-white border border-blue-200 rounded overflow-hidden">
                                                        <span className="bg-gray-50 text-[9px] text-gray-500 px-1 border-r border-gray-100 flex items-center h-7 font-semibold">D1</span>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max="100"
                                                            value={cpStockDisc1 || ""}
                                                            onChange={(e) => setCpStockDisc1(Number(e.target.value) || 0)}
                                                            className="h-7 border-0 rounded-none text-[11px] focus-visible:ring-0 text-center p-0 w-full"
                                                            placeholder="30"
                                                        />
                                                        <span className="pr-1 text-[9px] text-gray-400">%</span>
                                                    </div>
                                                    <span className="text-gray-400 text-[10px] font-bold">+</span>
                                                    <div className="flex-1 flex items-center bg-white border border-blue-200 rounded overflow-hidden">
                                                        <span className="bg-gray-50 text-[9px] text-gray-500 px-1 border-r border-gray-100 flex items-center h-7 font-semibold">D2</span>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max="100"
                                                            value={cpStockDisc2 || ""}
                                                            onChange={(e) => setCpStockDisc2(Number(e.target.value) || 0)}
                                                            className="h-7 border-0 rounded-none text-[11px] focus-visible:ring-0 text-center p-0 w-full"
                                                            placeholder="37"
                                                        />
                                                        <span className="pr-1 text-[9px] text-gray-400">%</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div>
                                                <span className="text-[9px] font-semibold text-blue-700 block mb-1">No Stock (Indent)</span>
                                                <div className="flex items-center gap-0.5">
                                                    <div className="flex-1 flex items-center bg-white border border-blue-200 rounded overflow-hidden">
                                                        <span className="bg-gray-50 text-[9px] text-gray-500 px-1 border-r border-gray-100 flex items-center h-7 font-semibold">D1</span>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max="100"
                                                            value={cpIndentDisc1 || ""}
                                                            onChange={(e) => setCpIndentDisc1(Number(e.target.value) || 0)}
                                                            className="h-7 border-0 rounded-none text-[11px] focus-visible:ring-0 text-center p-0 w-full"
                                                            placeholder="30"
                                                        />
                                                        <span className="pr-1 text-[9px] text-gray-400">%</span>
                                                    </div>
                                                    <span className="text-gray-400 text-[10px] font-bold">+</span>
                                                    <div className="flex-1 flex items-center bg-white border border-blue-200 rounded overflow-hidden">
                                                        <span className="bg-gray-50 text-[9px] text-gray-500 px-1 border-r border-gray-100 flex items-center h-7 font-semibold">D2</span>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max="100"
                                                            value={cpIndentDisc2 || ""}
                                                            onChange={(e) => setCpIndentDisc2(Number(e.target.value) || 0)}
                                                            className="h-7 border-0 rounded-none text-[11px] focus-visible:ring-0 text-center p-0 w-full"
                                                            placeholder="37"
                                                        />
                                                        <span className="pr-1 text-[9px] text-gray-400">%</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    <Button 
                                        onClick={applyCategoryDiscount}
                                        className="w-full h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded-lg shadow-sm font-semibold"
                                        disabled={items.length === 0}
                                    >
                                        Terapkan Diskon Kategori
                                    </Button>
                                </div>
                            )}
                        </div>

                        <div className="mt-3">
                            <Label className="text-[10px] text-gray-700 font-bold mb-1 block">Keterangan / Notes (Opsional)</Label>
                            <textarea
                                className="w-full text-xs p-2 border border-gray-200 rounded min-h-[80px]"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="Keterangan penawaran..."
                            />
                        </div>
                    </div>
                )}
                
                <div className="bg-white rounded-xl border border-gray-200 p-3.5 shadow-sm relative" ref={searchContainerRef}>
                    <div className="flex items-center p-1 bg-gray-100/80 rounded-lg w-fit mb-3">
                        <button 
                            className={`text-xs font-semibold px-4 py-1.5 rounded-md transition-all ${activeTab === 'search' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                            onClick={() => setActiveTab('search')}
                        >
                            Cari Produk
                        </button>
                        <button 
                            className={`text-xs font-semibold px-4 py-1.5 rounded-md transition-all ${activeTab === 'paste' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                            onClick={() => setActiveTab('paste')}
                        >
                            Copy & Paste List
                        </button>
                        <button 
                            className={`text-xs font-semibold px-4 py-1.5 rounded-md transition-all ${activeTab === 'excel' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                            onClick={() => setActiveTab('excel')}
                        >
                            Import Excel
                        </button>
                    </div>

                    {activeTab === 'search' ? (
                        <form onSubmit={handleSkuSearch} className="flex gap-2">
                            <div className="relative flex-1">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                                <Input
                                    placeholder="Ketik SKU atau nama produk untuk ditambahkan..."
                                    value={skuInput}
                                    onChange={e => setSkuInput(e.target.value)}
                                    onFocus={() => {
                                        if (skuInput.trim().length >= 2) setShowSuggestions(true);
                                    }}
                                    className="pl-9 pr-8 h-9 text-sm rounded-md border-gray-300 focus-visible:ring-red-500"
                                    autoComplete="off"
                                />
                                {skuInput && (
                                    <button
                                        type="button"
                                        onClick={() => { setSkuInput(""); setShowSuggestions(false); }}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-full p-1 transition-colors"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                            <Button type="submit" disabled={isSearching || !skuInput} variant="red" className="h-9 px-4 rounded-md text-xs font-medium shadow-sm hover:shadow-md transition-all text-sm">
                                {isSearching ? "Mencari..." : "Tambah"}
                            </Button>
                        </form>
                    ) : activeTab === 'paste' ? (
                        <div className="flex flex-col gap-3">
                            <textarea
                                value={pasteContent}
                                onChange={e => setPasteContent(e.target.value)}
                                placeholder="Paste daftar SKU di sini (pisahkan dengan koma atau baris baru)... Contoh:&#10;SKU-A 2&#10;SKU-B 3&#10;SKU-C"
                                className="w-full h-24 p-2.5 text-xs border border-gray-300 rounded-lg focus:ring-1 focus:ring-red-500 focus:border-red-500 resize-none"
                            />
                            <div className="flex justify-between items-center">
                                <p className="text-xs text-gray-400 italic">*SKU yang tidak ditemukan akan ditandai</p>
                                <Button 
                                    onClick={handleProcessPaste} 
                                    disabled={isProcessingPaste || !pasteContent.trim()} 
                                    variant="red" 
                                    className="h-8 px-4 rounded-md font-medium text-xs shadow-sm"
                                >
                                    {isProcessingPaste ? "Memproses..." : "Submit List"}
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <div
                            onDragOver={onDragOver}
                            onDragLeave={onDragLeave}
                            onDrop={onDrop}
                            className={`flex flex-col gap-3 rounded-lg border-2 border-dashed p-4 transition-all text-center ${isDragging ? 'border-emerald-400 bg-emerald-50/50' : 'border-gray-200 bg-gray-50/50'}`}
                        >
                            <div className="flex items-center justify-center gap-2 text-gray-500">
                                <FileSpreadsheet className="w-5 h-5 text-emerald-500" />
                                <span className="text-sm font-semibold text-gray-700">
                                    {isDragging ? "Lepaskan file di sini..." : "Pilih atau tarik file Excel"}
                                </span>
                            </div>
                            <p className="text-xs text-gray-400">Format yang didukung: .xlsx, .xls, .csv</p>
                            <input
                                type="file"
                                accept=".xlsx, .xls, .csv"
                                className="hidden"
                                ref={fileInputRef}
                                onChange={handleExcelUpload}
                            />
                            <div className="flex gap-2">
                                <button
                                    onClick={() => fileInputRef.current?.click()}
                                    disabled={isUploading}
                                    className="flex-1 inline-flex justify-center items-center gap-2 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-all shadow-sm disabled:opacity-50"
                                >
                                    <FileSpreadsheet className="w-4 h-4" />
                                    {isUploading ? "Memproses..." : "Pilih File"}
                                </button>
                                <button
                                    onClick={downloadTemplate}
                                    className="flex-1 inline-flex justify-center items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                                >
                                    <Download className="w-4 h-4 text-gray-400" />
                                    Unduh Template
                                </button>
                            </div>
                        </div>
                    )}

                    {activeTab === 'search' && showSuggestions && (suggestions.length > 0 || isSearchingSuggestions) && (
                        <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-xl shadow-xl border border-gray-100 z-50 max-h-80 overflow-y-auto overflow-x-hidden">
                            {isSearchingSuggestions && (
                                <div className="p-6 text-center text-sm text-gray-400 flex flex-col items-center justify-center gap-3">
                                    <div className="w-6 h-6 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
                                    Mencari produk...
                                </div>
                            )}
                            {!isSearchingSuggestions && suggestions.length === 0 && (
                                <div className="p-6 text-center text-sm text-gray-400">
                                    Produk tidak ditemukan
                                </div>
                            )}
                            {!isSearchingSuggestions && suggestions.map((suggestion) => {
                                const priceInfo = getPriceInfo(suggestion.price, suggestion.category || null, suggestion.availableToSell, suggestion.brand || null, false, suggestion.sku, suggestion.name);
                                const suggestionStockStatus: 'READY' | 'INDENT' = suggestion.availableToSell > 0 ? 'READY' : 'INDENT';
                                const defDisc = getDefaultCategorySalesDiscount(suggestion.category, suggestionStockStatus);
                                const salesResolved = resolveSalesProductDiscount(
                                    suggestion.price,
                                    suggestion.sku,
                                    suggestionStockStatus,
                                    defDisc.d1,
                                    defDisc.d2,
                                    productDiscounts
                                );
                                const salesNetPrice = Math.round(
                                    salesResolved.basePrice * (1 - salesResolved.d1 / 100) * (1 - salesResolved.d2 / 100)
                                );
                                const salesSavingsPct =
                                    salesResolved.normalBasePrice > 0 && salesNetPrice < salesResolved.normalBasePrice
                                        ? Math.round(((salesResolved.normalBasePrice - salesNetPrice) / salesResolved.normalBasePrice) * 100)
                                        : 0;
                                const isSalesOrAdmin = isSalesUser;
                                const showPromoBadge = isSalesOrAdmin ? salesResolved.promoApplied && salesResolved.promoRule : priceInfo.isProductDiscount;
                                const promoBadgeRule = isSalesOrAdmin ? salesResolved.promoRule : priceInfo.productDiscountRule;
                                const promoSavingsPct = isSalesOrAdmin ? salesSavingsPct : (priceInfo.savingsPercent || 0);
                                const salesDisplayPrice = salesResolved.promoApplied ? salesNetPrice : salesResolved.basePrice;
                                const showSalesStrike = salesResolved.promoApplied && salesResolved.normalBasePrice > salesDisplayPrice;
                                return (
                                    <button
                                        key={suggestion.id}
                                        onClick={() => handleSuggestionClick(suggestion)}
                                        className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50 transition-colors text-left border-b border-gray-50 last:border-0 group"
                                    >
                                        <div className="w-10 h-10 bg-white border border-gray-100 rounded-lg flex-shrink-0 relative overflow-hidden text-[10px] flex items-center justify-center text-gray-400">
                                            {suggestion.image ? (
                                                <Image src={suggestion.image} alt={suggestion.name} fill className="object-contain p-1" />
                                            ) : "No Img"}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-gray-900 truncate">{suggestion.name}</p>
                                            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                                <p className="text-xs text-gray-500 font-mono bg-gray-100 px-1.5 py-0.5 rounded">SKU: {suggestion.sku}</p>
                                                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${suggestion.availableToSell > 0 ? 'bg-green-50 text-green-600 border border-green-100' : 'bg-amber-50 text-amber-600 border border-amber-100'}`}>
                                                    {suggestion.availableToSell > 0 ? `Ready: ${suggestion.availableToSell}` : 'Indent'}
                                                </span>
                                                {showPromoBadge && promoBadgeRule && (
                                                    <PromoBadge
                                                        label={promoBadgeRule.badgeLabel}
                                                        savingsPercent={promoSavingsPct}
                                                        size="xs"
                                                    />
                                                )}
                                            </div>
                                            <div className="flex items-center gap-2 mt-1">
                                                {isSalesOrAdmin ? (
                                                    showSalesStrike && (
                                                        <span className="text-xs text-gray-400 line-through leading-tight">
                                                            Rp {salesResolved.normalBasePrice.toLocaleString("id-ID")}
                                                        </span>
                                                    )
                                                ) : (
                                                    priceInfo.hasDiscount && (priceInfo.isCustomerDiscount || priceInfo.isProductDiscount) && priceInfo.originalPriceWithPPN > priceInfo.discountedPriceWithPPN && (
                                                        <span className="text-xs text-gray-400 line-through leading-tight">
                                                            Rp {priceInfo.originalPriceWithPPN.toLocaleString("id-ID")}
                                                        </span>
                                                    )
                                                )}
                                                <p className="text-xs font-bold text-red-600">
                                                    {isPlcOrVsd(suggestion.category)
                                                        ? "Harga Kustom (wajib input di tabel)"
                                                        : `Rp ${(isSalesOrAdmin ? salesDisplayPrice : priceInfo.discountedPriceWithPPN).toLocaleString("id-ID")}`
                                                    }
                                                </p>
                                            </div>
                                        </div>
                                        <div className="w-7 h-7 rounded-full bg-red-50 text-red-600 flex items-center justify-center flex-shrink-0 group-hover:bg-red-600 group-hover:text-white transition-colors">
                                            <Plus className="w-4 h-4" />
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                {items.length > 0 ? (
                    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
                        <div className="overflow-x-auto">
                            <DndContext
                                sensors={sensors}
                                collisionDetection={closestCenter}
                                onDragEnd={handleDragEnd}
                            >
                                <SortableContext
                                    items={items.map(i => i.customId)}
                                    strategy={verticalListSortingStrategy}
                                >
                                    <table className="w-full text-sm" style={{ tableLayout: 'fixed' }}>
                                        <colgroup>
                                            <col style={{ width: '2.5%' }} />
                                            <col style={{ width: userRole === 'SALES' ? '25%' : '35%' }} />
                                            <col style={{ width: '13%' }} />
                                            <col style={{ width: '11%' }} />
                                            <col style={{ width: '12%' }} />
                                            {userRole === 'SALES' && (
                                                <>
                                                    <col style={{ width: '7%' }} />
                                                    <col style={{ width: '7%' }} />
                                                </>
                                            )}
                                            <col style={{ width: '15.5%' }} />
                                            <col style={{ width: '7%' }} />
                                        </colgroup>
                                        <thead>
                                            <tr className="bg-gray-50/80 border-b border-gray-200">
                                                <th className="px-1.5 py-2.5"></th>
                                                <th className="px-2 py-2.5 text-left text-[11px] font-bold text-gray-500 uppercase tracking-wide whitespace-nowrap">Produk</th>
                                                <th className="px-2 py-2.5 text-left text-[11px] font-bold text-gray-500 uppercase tracking-wide whitespace-nowrap">Harga Satuan</th>
                                                <th className="px-2 py-2.5 text-left text-[11px] font-bold text-gray-500 uppercase tracking-wide whitespace-nowrap">Status</th>
                                                <th className="px-2 py-2.5 text-center text-[11px] font-bold text-gray-500 uppercase tracking-wide whitespace-nowrap">Qty</th>
                                                {userRole === 'SALES' && (
                                                    <>
                                                        <th className="px-1 py-2.5 text-center text-[11px] font-bold text-gray-500 uppercase tracking-wide whitespace-nowrap">Diskon 1</th>
                                                        <th className="px-1 py-2.5 text-center text-[11px] font-bold text-gray-500 uppercase tracking-wide whitespace-nowrap">Diskon 2</th>
                                                    </>
                                                )}
                                                <th className="px-2 py-2.5 text-right text-[11px] font-bold text-gray-500 uppercase tracking-wide whitespace-nowrap">Subtotal</th>
                                                <th className="px-1.5 py-2.5 text-center"></th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100">
                                            {items.map((item) => (
                                                <SortableRow
                                                    key={item.customId}
                                                    item={item}
                                                    updateQty={updateQty}
                                                    updateQtyDirect={updateQtyDirect}
                                                    removeItem={removeItem}
                                                    onRequestDelete={(id, name, sku) => setItemToDelete({ id, name, sku })}
                                                    isLoggedIn={isLoggedIn}
                                                    userRole={userRole || null}
                                                    updateItemDiscount={updateItemDiscount}
                                                    onReplaceClick={(id) => setReplaceState({ isOpen: true, customId: id })}
                                                    getItemBasePrice={getItemBasePrice}
                                                    getItemSalesResolution={getItemSalesResolution}
                                                    onApplyPromo={applyPromoToItem}
                                                    updateItemCustomPrice={updateItemCustomPrice}
                                                    productDiscounts={productDiscounts}
                                                />
                                            ))}
                                        </tbody>
                                    </table>
                                </SortableContext>
                            </DndContext>
                        </div>
                    </div>
                ) : (
                    <div className="bg-white rounded-xl border border-dashed border-gray-200 py-10 text-center shadow-sm">
                        <div className="w-12 h-12 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-3">
                            <ShoppingCart className="w-5 h-5 text-gray-300" />
                        </div>
                        <p className="text-gray-900 font-semibold text-sm">Daftar pesanan masih kosong</p>
                        <p className="text-gray-500 mt-1 text-xs max-w-xs mx-auto">Tambahkan produk dari pencarian, copy-paste, atau file Excel.</p>
                    </div>
                )}
            </div>

            <div className={`w-full flex-shrink-0 flex flex-col gap-4 lg:sticky lg:top-[160px] ${userRole === 'SALES' ? 'lg:w-[260px]' : 'lg:w-[260px]'}`}>
                {/* Excel import - hidden for SALES (moved into search panel tabs) */}
                {userRole !== 'SALES' && <div
                    onDragOver={onDragOver}
                    onDragLeave={onDragLeave}
                    onDrop={onDrop}
                    className={`bg-white rounded-xl border transition-all p-4 shadow-sm ${isDragging
                        ? "border-emerald-500 border-dashed bg-emerald-50/50 scale-[1.02] shadow-emerald-100"
                        : "border-gray-200 border-solid"
                        }`}
                >
                    <div className="flex items-center gap-2 mb-2">
                        <div className="p-2 bg-emerald-50 rounded-lg text-emerald-600">
                            <FileSpreadsheet className="w-5 h-5" />
                        </div>
                        <h3 className="font-bold text-gray-900 text-sm">Impor via Excel</h3>
                    </div>
                    <p className="text-xs text-gray-500 mb-4 leading-relaxed">
                        Masukkan daftar produk dalam jumlah besar dengan format Excel (.xlsx, .csv).
                    </p>
                    
                    <div className="space-y-3">
                        <button
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploading}
                            className="w-full inline-flex justify-center items-center gap-2 px-3 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-all shadow-sm hover:shadow-md disabled:opacity-50"
                        >
                            {isUploading ? "Memproses Data..." : "Pilih File Excel"}
                        </button>
                        <input
                            type="file"
                            accept=".xlsx, .xls, .csv"
                            className="hidden"
                            ref={fileInputRef}
                            onChange={handleExcelUpload}
                        />
                        <button
                            onClick={downloadTemplate}
                            className="w-full inline-flex justify-center items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                        >
                            <Download className="w-4 h-4 text-gray-400" />
                            Unduh Template
                        </button>
                    </div>
                    
                    {isDragging ? (
                        <p className="text-xs text-center text-emerald-600 font-medium mt-4 animate-pulse">
                            Lepaskan file di sini...
                        </p>
                    ) : (
                        <p className="text-xs text-center text-gray-400 mt-4 italic">
                            * Atau tarik & drop file ke area ini
                        </p>
                    )}
                </div>}

                {/* SALES: Discount Panel */}
                {userRole === 'SALES' && (
                    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                        {/* Header */}
                        <div className="flex items-center justify-between px-4 pt-3.5 pb-3 border-b border-gray-100 flex-shrink-0">
                            <h3 className="font-bold text-gray-900 text-sm flex items-center gap-2">
                                <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-red-600 text-white text-[10px] font-black">%</span>
                                Set Diskon
                            </h3>
                        </div>

                        {/* Tab bar */}
                        <div className="flex border-b border-gray-100 flex-shrink-0">
                            <button
                                className={`flex-1 text-xs font-semibold py-2.5 transition-all border-b-2 -mb-px ${discountTab === 'all' ? 'border-red-500 text-red-600 bg-red-50/40' : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'}`}
                                onClick={() => setDiscountTab('all')}
                            >
                                Semua Item
                            </button>
                            <button
                                className={`flex-1 text-xs font-semibold py-2.5 transition-all border-b-2 -mb-px ${discountTab === 'category' ? 'border-red-500 text-red-600 bg-red-50/40' : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'}`}
                                onClick={() => setDiscountTab('category')}
                            >
                                Per Kategori
                            </button>
                        </div>

                        {/* Content */}
                        <div>
                        {discountTab === 'all' ? (
                            <div className="p-4 space-y-3">
                                <p className="text-[10px] text-gray-400">Terapkan diskon bertingkat ke seluruh item dalam daftar sekaligus.</p>
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="flex flex-col gap-1.5">
                                        <span className="text-[10px] font-bold text-gray-600 uppercase tracking-wider">Diskon 1</span>
                                        <div className="flex items-center bg-white border-2 border-gray-200 rounded-xl overflow-hidden focus-within:border-red-400 transition-colors">
                                            <span className="bg-red-600 text-[11px] font-black text-white px-2.5 flex items-center self-stretch flex-shrink-0">D1</span>
                                            <Input type="number" min="0" max="100" value={bulkDisc1 || ""} onChange={(e) => setBulkDisc1(Number(e.target.value) || 0)} className="h-9 border-0 rounded-none text-sm font-bold focus-visible:ring-0 text-center bg-transparent px-1 min-w-0 flex-1" placeholder="0" />
                                            <span className="pr-2 text-xs text-gray-400 font-semibold flex-shrink-0">%</span>
                                        </div>
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        <span className="text-[10px] font-bold text-gray-600 uppercase tracking-wider">Diskon 2</span>
                                        <div className="flex items-center bg-white border-2 border-gray-200 rounded-xl overflow-hidden focus-within:border-red-400 transition-colors">
                                            <span className="bg-red-600 text-[11px] font-black text-white px-2.5 flex items-center self-stretch flex-shrink-0">D2</span>
                                            <Input type="number" min="0" max="100" value={bulkDisc2 || ""} onChange={(e) => setBulkDisc2(Number(e.target.value) || 0)} className="h-9 border-0 rounded-none text-sm font-bold focus-visible:ring-0 text-center bg-transparent px-1 min-w-0 flex-1" placeholder="0" />
                                            <span className="pr-2 text-xs text-gray-400 font-semibold flex-shrink-0">%</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="p-3 space-y-3">
                                {/* LP Card */}
                                <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-2.5 shadow-sm">
                                    <div className="flex items-center gap-2 pb-1 border-b border-gray-100">
                                        <span className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" />
                                        <span className="text-xs text-gray-900 font-bold">Low Voltage (LP)</span>
                                    </div>
                                    
                                    {/* LP Stock Row */}
                                    <div className="bg-gray-50/60 border border-gray-200/80 rounded-lg p-2 space-y-1">
                                        <div className="flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 flex-shrink-0" />
                                            <span className="text-[9px] font-bold text-gray-700 uppercase tracking-wide">Stock (Ready)</span>
                                        </div>
                                        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                                            <div className="flex items-center bg-white border border-gray-200 rounded-md overflow-hidden focus-within:border-red-500">
                                                <span className="bg-gray-100 text-[9px] font-bold text-gray-700 px-1.5 flex items-center h-7 flex-shrink-0 border-r border-gray-200">D1</span>
                                                <Input type="number" min="0" max="100" value={lpStockDisc1 || ""} onChange={(e) => setLpStockDisc1(Number(e.target.value) || 0)} className="h-7 border-0 rounded-none text-xs font-bold focus-visible:ring-0 text-center px-0.5 min-w-0 flex-1" placeholder="0" />
                                                <span className="pr-1.5 text-[10px] text-gray-400 flex-shrink-0">%</span>
                                            </div>
                                            <span className="text-gray-300 text-xs font-bold">+</span>
                                            <div className="flex items-center bg-white border border-gray-200 rounded-md overflow-hidden focus-within:border-red-500">
                                                <span className="bg-gray-100 text-[9px] font-bold text-gray-700 px-1.5 flex items-center h-7 flex-shrink-0 border-r border-gray-200">D2</span>
                                                <Input type="number" min="0" max="100" value={lpStockDisc2 || ""} onChange={(e) => setLpStockDisc2(Number(e.target.value) || 0)} className="h-7 border-0 rounded-none text-xs font-bold focus-visible:ring-0 text-center px-0.5 min-w-0 flex-1" placeholder="0" />
                                                <span className="pr-1.5 text-[10px] text-gray-400 flex-shrink-0">%</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* LP Indent Row */}
                                    <div className="bg-gray-50/60 border border-gray-200/80 rounded-lg p-2 space-y-1">
                                        <div className="flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 flex-shrink-0" />
                                            <span className="text-[9px] font-bold text-gray-700 uppercase tracking-wide">No Stock (Indent)</span>
                                        </div>
                                        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                                            <div className="flex items-center bg-white border border-gray-200 rounded-md overflow-hidden focus-within:border-red-500">
                                                <span className="bg-gray-100 text-[9px] font-bold text-gray-700 px-1.5 flex items-center h-7 flex-shrink-0 border-r border-gray-200">D1</span>
                                                <Input type="number" min="0" max="100" value={lpIndentDisc1 || ""} onChange={(e) => setLpIndentDisc1(Number(e.target.value) || 0)} className="h-7 border-0 rounded-none text-xs font-bold focus-visible:ring-0 text-center px-0.5 min-w-0 flex-1" placeholder="0" />
                                                <span className="pr-1.5 text-[10px] text-gray-400 flex-shrink-0">%</span>
                                            </div>
                                            <span className="text-gray-300 text-xs font-bold">+</span>
                                            <div className="flex items-center bg-white border border-gray-200 rounded-md overflow-hidden focus-within:border-red-500">
                                                <span className="bg-gray-100 text-[9px] font-bold text-gray-700 px-1.5 flex items-center h-7 flex-shrink-0 border-r border-gray-200">D2</span>
                                                <Input type="number" min="0" max="100" value={lpIndentDisc2 || ""} onChange={(e) => setLpIndentDisc2(Number(e.target.value) || 0)} className="h-7 border-0 rounded-none text-xs font-bold focus-visible:ring-0 text-center px-0.5 min-w-0 flex-1" placeholder="0" />
                                                <span className="pr-1.5 text-[10px] text-gray-400 flex-shrink-0">%</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* CP Card */}
                                <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-2.5 shadow-sm">
                                    <div className="flex items-center gap-2 pb-1 border-b border-gray-100">
                                        <span className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" />
                                        <span className="text-xs text-gray-900 font-bold">Control Product (CP)</span>
                                    </div>

                                    {/* CP Stock Row */}
                                    <div className="bg-gray-50/60 border border-gray-200/80 rounded-lg p-2 space-y-1">
                                        <div className="flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 flex-shrink-0" />
                                            <span className="text-[9px] font-bold text-gray-700 uppercase tracking-wide">Stock (Ready)</span>
                                        </div>
                                        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                                            <div className="flex items-center bg-white border border-gray-200 rounded-md overflow-hidden focus-within:border-red-500">
                                                <span className="bg-gray-100 text-[9px] font-bold text-gray-700 px-1.5 flex items-center h-7 flex-shrink-0 border-r border-gray-200">D1</span>
                                                <Input type="number" min="0" max="100" value={cpStockDisc1 || ""} onChange={(e) => setCpStockDisc1(Number(e.target.value) || 0)} className="h-7 border-0 rounded-none text-xs font-bold focus-visible:ring-0 text-center px-0.5 min-w-0 flex-1" placeholder="0" />
                                                <span className="pr-1.5 text-[10px] text-gray-400 flex-shrink-0">%</span>
                                            </div>
                                            <span className="text-gray-300 text-xs font-bold">+</span>
                                            <div className="flex items-center bg-white border border-gray-200 rounded-md overflow-hidden focus-within:border-red-500">
                                                <span className="bg-gray-100 text-[9px] font-bold text-gray-700 px-1.5 flex items-center h-7 flex-shrink-0 border-r border-gray-200">D2</span>
                                                <Input type="number" min="0" max="100" value={cpStockDisc2 || ""} onChange={(e) => setCpStockDisc2(Number(e.target.value) || 0)} className="h-7 border-0 rounded-none text-xs font-bold focus-visible:ring-0 text-center px-0.5 min-w-0 flex-1" placeholder="0" />
                                                <span className="pr-1.5 text-[10px] text-gray-400 flex-shrink-0">%</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* CP Indent Row */}
                                    <div className="bg-gray-50/60 border border-gray-200/80 rounded-lg p-2 space-y-1">
                                        <div className="flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 flex-shrink-0" />
                                            <span className="text-[9px] font-bold text-gray-700 uppercase tracking-wide">No Stock (Indent)</span>
                                        </div>
                                        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                                            <div className="flex items-center bg-white border border-gray-200 rounded-md overflow-hidden focus-within:border-red-500">
                                                <span className="bg-gray-100 text-[9px] font-bold text-gray-700 px-1.5 flex items-center h-7 flex-shrink-0 border-r border-gray-200">D1</span>
                                                <Input type="number" min="0" max="100" value={cpIndentDisc1 || ""} onChange={(e) => setCpIndentDisc1(Number(e.target.value) || 0)} className="h-7 border-0 rounded-none text-xs font-bold focus-visible:ring-0 text-center px-0.5 min-w-0 flex-1" placeholder="0" />
                                                <span className="pr-1.5 text-[10px] text-gray-400 flex-shrink-0">%</span>
                                            </div>
                                            <span className="text-gray-300 text-xs font-bold">+</span>
                                            <div className="flex items-center bg-white border border-gray-200 rounded-md overflow-hidden focus-within:border-red-500">
                                                <span className="bg-gray-100 text-[9px] font-bold text-gray-700 px-1.5 flex items-center h-7 flex-shrink-0 border-r border-gray-200">D2</span>
                                                <Input type="number" min="0" max="100" value={cpIndentDisc2 || ""} onChange={(e) => setCpIndentDisc2(Number(e.target.value) || 0)} className="h-7 border-0 rounded-none text-xs font-bold focus-visible:ring-0 text-center px-0.5 min-w-0 flex-1" placeholder="0" />
                                                <span className="pr-1.5 text-[10px] text-gray-400 flex-shrink-0">%</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                        </div>

                        {/* Sticky Apply Button */}
                        <div className="p-3 border-t border-gray-100 bg-white flex-shrink-0">
                            {discountTab === 'all' ? (
                                <Button
                                    onClick={applyBulkDiscount}
                                    disabled={items.length === 0}
                                    className="w-full h-10 text-xs font-bold bg-red-600 hover:bg-red-700 active:bg-red-800 text-white shadow-md hover:shadow-lg transition-all rounded-xl flex items-center justify-center gap-2"
                                >
                                    <span className="text-base leading-none">✓</span> Terapkan ke Semua Item
                                </Button>
                            ) : (
                                <Button
                                    onClick={applyCategoryDiscount}
                                    disabled={items.length === 0}
                                    className="w-full h-10 text-xs font-bold bg-red-600 hover:bg-red-700 active:bg-red-800 text-white shadow-md hover:shadow-lg transition-all rounded-xl flex items-center justify-center gap-2"
                                >
                                    <span className="text-base leading-none">✓</span> Terapkan Diskon Kategori
                                </Button>
                            )}
                        </div>
                    </div>
                )}


                {/* SALES: Notes */}
                {userRole === 'SALES' && (
                    <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
                        <Label className="text-xs text-gray-700 font-bold mb-2 block">Keterangan / Notes</Label>
                        <textarea
                            className="w-full text-xs p-2.5 border border-gray-200 rounded-lg min-h-[120px] resize-y focus:outline-none focus:ring-1 focus:ring-red-400 text-gray-800 bg-gray-50/50 leading-relaxed font-medium"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Keterangan penawaran..."
                            rows={5}
                        />
                    </div>
                )}

                <div className="bg-white rounded-xl border border-gray-200 p-3.5 shadow-sm space-y-3">
                    <h3 className="font-bold text-gray-900 text-xs uppercase tracking-wider pb-2 border-b border-gray-100">Ringkasan Pesanan</h3>
                    
                    <div className="space-y-1.5 text-xs text-gray-600">
                        <div className="flex justify-between items-center">
                            <span>Total Macam Item</span>
                            <span className="font-bold text-gray-900 bg-gray-100 px-2 py-0.5 rounded text-[11px]">{items.length}</span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span>Total Kuantitas</span>
                            <span className="font-bold text-gray-900 bg-gray-100 px-2 py-0.5 rounded text-[11px]">{totalQty}</span>
                        </div>
                        <div className="pt-2 border-t border-gray-100 space-y-1">
                            {userRole === 'SALES' ? (
                                <>
                                    <div className="flex justify-between items-center text-gray-600">
                                        <span>Subtotal</span>
                                        <span className="font-bold text-gray-900">
                                            Rp {totalAmount.toLocaleString("id-ID")}
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center text-gray-500">
                                        <span>PPN 11%</span>
                                        <span className="font-semibold text-gray-600">
                                            Rp {Math.ceil(totalAmount * 0.11).toLocaleString("id-ID")}
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center pt-1.5 border-t border-gray-100">
                                        <span className="font-bold text-gray-900">Total Akhir</span>
                                        <span className="font-black text-red-600 text-sm">
                                            Rp {Math.ceil(totalAmount * 1.11).toLocaleString("id-ID")}
                                        </span>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="flex justify-between items-center">
                                        <span className="font-bold text-gray-900">Total</span>
                                        <span className="font-black text-red-600 text-sm">
                                            Rp {totalAmount.toLocaleString("id-ID")}
                                        </span>
                                    </div>
                                    <p className="text-[10px] text-gray-400 text-right">* Sudah termasuk PPN 11%</p>
                                </>
                            )}
                        </div>
                    </div>

                    <div className="space-y-2 pt-1 border-t border-gray-100">
                        {items.some(i => !i.isNotFound && (!getItemBasePrice(i) || getItemBasePrice(i) <= 0)) && (
                            <div className="p-2 bg-amber-50 border border-amber-200 rounded-lg text-[10px] text-amber-800 flex items-start gap-1.5">
                                <span className="text-xs">⚠️</span>
                                <span>Terdapat produk PLC/VSD yang harganya belum diisi. Silakan lengkapi harga pada tabel pesanan.</span>
                            </div>
                        )}
                        {/* SALES: Accurate - Primary Action */}
                        {userRole === 'SALES' && (
                            <>
                                <Button
                                    size="sm"
                                    onClick={handleCreateAccurateSq}
                                    disabled={items.length === 0 || isCreatingAccurateSq || !selectedCustomer}
                                    className="w-full gap-1.5 h-9 rounded-lg font-bold text-xs bg-red-600 hover:bg-red-700 text-white shadow-xs transition-all disabled:opacity-60"
                                >
                                    <CheckCircle2 className="w-4 h-4" />
                                    {isCreatingAccurateSq ? "Memproses..." : "Buat Penawaran Accurate"}
                                </Button>
                                {!selectedCustomer && items.length > 0 && (
                                    <p className="text-[10px] text-amber-700 text-center font-medium bg-amber-50 border border-amber-200/70 rounded px-2 py-1">⚠ Pilih pelanggan di atas terlebih dahulu</p>
                                )}

                                {/* Readonly SQ Number Input */}
                                <div className="flex flex-col gap-1 p-2 bg-red-50/50 rounded-lg border border-red-100">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[9px] font-bold text-red-700 uppercase tracking-wider">No. Quotation</label>
                                        <button
                                            onClick={fetchNextHsq}
                                            disabled={isSyncingHsq}
                                            className="text-[9px] font-semibold flex items-center gap-1 text-red-600 hover:text-red-700 bg-white px-1.5 py-0.5 rounded border border-red-200 shadow-2xs hover:shadow transition-all disabled:opacity-50"
                                            title="Auto Sync No. SQ"
                                        >
                                            <RotateCcw className={`w-2.5 h-2.5 ${isSyncingHsq ? 'animate-spin' : ''}`} />
                                            Sync
                                        </button>
                                    </div>
                                    <Input
                                        type="text"
                                        readOnly
                                        value={nextHsqNo}
                                        placeholder="HSQ/..."
                                        className="h-7 text-xs font-mono font-bold bg-white text-gray-900 border-red-200 focus-visible:ring-0 rounded px-2 shadow-2xs cursor-default select-all"
                                    />
                                </div>

                                <div className="relative flex items-center gap-2 my-0.5">
                                    <div className="flex-1 h-px bg-gray-100" />
                                    <span className="text-[9px] text-gray-300 font-medium uppercase">atau</span>
                                    <div className="flex-1 h-px bg-gray-100" />
                                </div>
                            </>
                        )}

                        <Button
                            size="sm"
                            variant="red"
                            onClick={handleAddToCart}
                            disabled={items.length === 0}
                            className="w-full gap-1.5 h-9 rounded-lg font-bold text-xs shadow-2xs transition-all"
                        >
                            <ShoppingCart className="w-4 h-4" />
                            Masukkan Keranjang
                        </Button>

                        <div className="grid grid-cols-2 gap-1.5">
                            <button
                                onClick={downloadPDF}
                                disabled={items.length === 0}
                                className="inline-flex justify-center items-center gap-1.5 px-2 py-1.5 rounded-lg bg-white border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-all disabled:opacity-50 disabled:pointer-events-none shadow-2xs"
                            >
                                <FileDown className="w-3.5 h-3.5 text-red-500" />
                                Est. PDF
                            </button>
                            <button
                                onClick={downloadExcel}
                                disabled={items.length === 0}
                                className="inline-flex justify-center items-center gap-1.5 px-2 py-1.5 rounded-lg bg-white border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-all disabled:opacity-50 disabled:pointer-events-none shadow-2xs"
                            >
                                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                                Est. Excel
                            </button>
                        </div>

                        {items.length > 0 && (
                            <button
                                onClick={clearAll}
                                className="w-full inline-flex justify-center items-center gap-1 px-2 py-1 pt-1.5 rounded-lg text-[11px] font-bold text-gray-400 hover:text-red-600 hover:bg-red-50 transition-all"
                            >
                                <RotateCcw className="w-3 h-3" />
                                Bersihkan Daftar
                            </button>
                        )}
                    </div>
                </div>
            </div>

            <Dialog open={isCustomModalOpen} onOpenChange={setIsCustomModalOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle>Tambah Produk Kustom</DialogTitle>
                        <p className="text-sm text-gray-500">
                            Produk dengan SKU <span className="font-bold">{customProduct.sku}</span> tidak ditemukan. Masukkan detail produk secara manual.
                        </p>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label htmlFor="custom-sku">SKU</Label>
                            <Input
                                id="custom-sku"
                                value={customProduct.sku}
                                onChange={(e) => setCustomProduct({ ...customProduct, sku: e.target.value })}
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="custom-name">Nama Produk</Label>
                            <Input
                                id="custom-name"
                                value={customProduct.name}
                                placeholder="Contoh: Lampu LED 10W"
                                onChange={(e) => setCustomProduct({ ...customProduct, name: e.target.value })}
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="custom-price">Harga Satuan (Sebelum PPN)</Label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">Rp</span>
                                <Input
                                    id="custom-price"
                                    type="number"
                                    className="pl-9"
                                    value={customProduct.price || ""}
                                    onChange={(e) => setCustomProduct({ ...customProduct, price: parseFloat(e.target.value) || 0 })}
                                />
                            </div>
                            <p className="text-[10px] text-gray-400">* Harga akan diupdate oleh admin setelah sinkronisasi Accurate.</p>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="custom-qty">Jumlah (Qty)</Label>
                            <Input
                                id="custom-qty"
                                type="number"
                                min="1"
                                value={customProduct.qty}
                                onChange={(e) => setCustomProduct({ ...customProduct, qty: parseInt(e.target.value) || 1 })}
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsCustomModalOpen(false)}>Batal</Button>
                        <Button variant="red" onClick={handleAddCustomProduct}>Tambah ke Daftar</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={replaceState.isOpen} onOpenChange={(open) => {
                setReplaceState(prev => ({ ...prev, isOpen: open }));
                if (!open) {
                    setReplaceInput("");
                    setReplaceCategory("all");
                    setReplaceStock("all");
                    setReplacePole("");
                    setReplaceAmpere("");
                    setReplaceKa("");
                    setReplaceSuggestions([]);
                }
            }}>
                <DialogContent className="sm:max-w-[800px] w-full max-h-[90vh] flex flex-col overflow-hidden">
                    <DialogHeader className="flex flex-row justify-between items-start pr-8">
                        <div>
                            <DialogTitle>Ganti Produk</DialogTitle>
                            <p className="text-sm text-gray-500 mt-1">
                                Cari produk baru untuk menggantikan item di baris ini.
                            </p>
                        </div>
                        <div className="mt-1">
                            <button
                                type="button"
                                onClick={() => setReplaceStock(prev => prev === "all" ? "ready" : "all")}
                                className={`text-xs border rounded-md py-1.5 px-3 whitespace-nowrap font-medium transition-colors ${
                                    replaceStock === "ready" 
                                    ? "bg-green-50 border-green-200 text-green-700" 
                                    : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                                }`}
                            >
                                {replaceStock === "ready" ? "✓ Ready Stock" : "Ready Stock Only"}
                            </button>
                        </div>
                    </DialogHeader>
                    <div className="flex-1 overflow-hidden flex flex-col py-2">
                        {/* FILTER SECTION */}
                        <div className="flex flex-wrap gap-2 mb-3 flex-shrink-0">
                            <select
                                value={replaceCategory}
                                onChange={(e) => setReplaceCategory(e.target.value)}
                                className="text-xs border border-gray-200 rounded-md py-1.5 px-2 bg-white"
                            >
                                <option value="all">Semua Kategori</option>
                                {categories.map(c => (
                                    <option key={c} value={c}>{c}</option>
                                ))}
                            </select>
                            
                            <select
                                value={replacePole}
                                onChange={(e) => setReplacePole(e.target.value)}
                                className="text-xs border border-gray-200 rounded-md py-1.5 px-2 bg-white"
                            >
                                <option value="">Pole (Semua)</option>
                                {availableSpecs.poles.map(p => (
                                    <option key={p} value={p}>{p}</option>
                                ))}
                            </select>

                            <select
                                value={replaceAmpere}
                                onChange={(e) => setReplaceAmpere(e.target.value)}
                                className="text-xs border border-gray-200 rounded-md py-1.5 px-2 bg-white"
                            >
                                <option value="">Ampere (Semua)</option>
                                {availableSpecs.amperes.map(a => (
                                    <option key={a} value={a}>{a}</option>
                                ))}
                            </select>

                            <select
                                value={replaceKa}
                                onChange={(e) => setReplaceKa(e.target.value)}
                                className="text-xs border border-gray-200 rounded-md py-1.5 px-2 bg-white"
                            >
                                <option value="">Breaking Cap (Semua)</option>
                                {availableSpecs.breakingCapacities.map(k => (
                                    <option key={k} value={k}>{k}</option>
                                ))}
                            </select>

                        </div>

                        <div className="relative mb-4 flex-shrink-0">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                            <Input
                                type="text"
                                placeholder="Ketik SKU atau Nama Produk..."
                                value={replaceInput}
                                onChange={(e) => setReplaceInput(e.target.value)}
                                className="pl-9 bg-gray-50 border-gray-200"
                                autoFocus
                            />
                            {isSearchingReplace && (
                                <div className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 border-2 border-red-600 border-t-transparent rounded-full animate-spin" />
                            )}
                        </div>
                        
                        <div className="flex-1 overflow-y-auto pr-1">
                            {replaceSuggestions.length > 0 ? (
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pb-2">
                                    {replaceSuggestions.map((prod) => {
                                        const prodPriceInfo = getPriceInfo(prod.price, prod.category || null, prod.availableToSell, prod.brand || null, false, prod.sku, prod.name);
                                        const prodStockStatus: 'READY' | 'INDENT' = Number(prod.availableToSell || 0) > 0 ? 'READY' : 'INDENT';
                                        const defDisc = getDefaultCategorySalesDiscount(prod.category, prodStockStatus);
                                        const salesResolved = resolveSalesProductDiscount(
                                            prod.price,
                                            prod.sku,
                                            prodStockStatus,
                                            defDisc.d1,
                                            defDisc.d2,
                                            productDiscounts
                                        );
                                        const salesNetPrice = Math.round(
                                            salesResolved.basePrice * (1 - salesResolved.d1 / 100) * (1 - salesResolved.d2 / 100)
                                        );
                                        const salesSavingsPct =
                                            salesResolved.normalBasePrice > 0 && salesNetPrice < salesResolved.normalBasePrice
                                                ? Math.round(((salesResolved.normalBasePrice - salesNetPrice) / salesResolved.normalBasePrice) * 100)
                                                : 0;
                                        const isSalesOrAdmin = isSalesUser;
                                        const showPromoBadge = isSalesOrAdmin ? salesResolved.promoApplied && salesResolved.promoRule : prodPriceInfo.isProductDiscount;
                                        const promoBadgeRule = isSalesOrAdmin ? salesResolved.promoRule : prodPriceInfo.productDiscountRule;
                                        const promoSavingsPct = isSalesOrAdmin ? salesSavingsPct : (prodPriceInfo.savingsPercent || 0);
                                        const salesDisplayPrice = salesResolved.promoApplied ? salesNetPrice : salesResolved.basePrice;
                                        const showSalesStrike = salesResolved.promoApplied && salesResolved.normalBasePrice > salesDisplayPrice;

                                        return (
                                            <button
                                                key={prod.id}
                                                onClick={() => handleReplaceSuggestionClick(prod)}
                                                className="flex flex-col text-left bg-white border border-gray-200 rounded-xl hover:border-red-300 hover:shadow-md transition-all overflow-hidden group"
                                            >
                                                <div className="w-full aspect-square bg-gray-50 relative border-b border-gray-100">
                                                    {showPromoBadge && promoBadgeRule && (
                                                        <div className="absolute top-2 left-2 z-10">
                                                            <PromoBadge
                                                                label={promoBadgeRule.badgeLabel}
                                                                savingsPercent={promoSavingsPct}
                                                                size="xs"
                                                            />
                                                        </div>
                                                    )}
                                                    {prod.image ? (
                                                        <Image src={prod.image} alt={prod.name} fill className="object-cover group-hover:scale-105 transition-transform duration-300" />
                                                    ) : (
                                                        <div className="w-full h-full flex items-center justify-center text-xs text-gray-400">No Image</div>
                                                    )}
                                                </div>
                                                <div className="p-3 flex flex-col flex-1 w-full">
                                                    <p className="text-xs text-gray-500 mb-1">{prod.sku}</p>
                                                    <p className="text-xs font-medium text-gray-900 line-clamp-2 mb-3 leading-tight flex-1">{prod.name}</p>
                                                    
                                                    <div className="flex items-center justify-between mt-auto pt-2 border-t border-gray-50">
                                                        <div className="flex flex-col">
                                                            {!isPlcOrVsd(prod.category) && (isSalesOrAdmin ? showSalesStrike : prodPriceInfo.hasDiscount && (prodPriceInfo.isCustomerDiscount || prodPriceInfo.isProductDiscount) && prodPriceInfo.originalPriceWithPPN > prodPriceInfo.discountedPriceWithPPN) && (
                                                                <span className="text-[10px] text-gray-400 line-through leading-tight">
                                                                    Rp {(isSalesOrAdmin ? salesResolved.normalBasePrice : prodPriceInfo.originalPriceWithPPN).toLocaleString('id-ID')}
                                                                </span>
                                                            )}
                                                            <p className="text-sm font-bold text-red-600">
                                                                {isPlcOrVsd(prod.category)
                                                                    ? "Harga Kustom (wajib input di tabel)"
                                                                    : `Rp ${(isSalesOrAdmin ? salesDisplayPrice : prodPriceInfo.discountedPriceWithPPN).toLocaleString('id-ID')}`
                                                                }
                                                            </p>
                                                        </div>
                                                        <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium ${Number(prod.availableToSell || 0) > 0 ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
                                                            {Number(prod.availableToSell || 0) > 0 ? 'Ready' : 'Indent'}
                                                        </span>
                                                    </div>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : replaceInput.trim().length >= 2 && !isSearchingReplace ? (
                                <div className="py-8 text-center text-sm text-gray-500 bg-gray-50 rounded-lg border border-gray-100">
                                    Tidak ada produk ditemukan untuk &quot;{replaceInput}&quot;
                                </div>
                            ) : (
                                <div className="py-12 flex flex-col items-center justify-center text-gray-400">
                                    <Search className="w-8 h-8 mb-3 opacity-20" />
                                    <p className="text-sm">Ketik untuk mulai mencari produk pengganti</p>
                                </div>
                            )}
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Delete Item Confirmation Dialog */}
            <AlertDialog open={!!itemToDelete} onOpenChange={(open) => !open && setItemToDelete(null)}>
                <AlertDialogContent className="max-w-md rounded-2xl p-6 bg-white shadow-2xl border border-gray-100">
                    <AlertDialogHeader className="space-y-2">
                        <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center text-red-600 mb-2">
                            <Trash2 className="w-6 h-6" />
                        </div>
                        <AlertDialogTitle className="text-lg font-bold text-gray-900">Hapus Produk dari Pesanan?</AlertDialogTitle>
                        <AlertDialogDescription className="text-xs text-gray-600 leading-relaxed">
                            Apakah Anda yakin ingin menghapus <span className="font-bold text-gray-900">{itemToDelete?.sku}</span> ({itemToDelete?.name}) dari daftar pesanan besar?
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="mt-6 flex items-center justify-end gap-3">
                        <AlertDialogCancel className="h-9 px-4 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 border-0 rounded-xl transition-colors">
                            Batal
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmRemoveItem}
                            className="h-9 px-4 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors shadow-md shadow-red-200"
                        >
                            Hapus Produk
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

function SortableRow({ item, updateQty, updateQtyDirect, removeItem, onRequestDelete, isLoggedIn, userRole, updateItemDiscount, onReplaceClick, getItemBasePrice, getItemSalesResolution, onApplyPromo, updateItemCustomPrice, productDiscounts }: {
    item: BulkItem;
    updateQty: (id: string, delta: number) => void;
    updateQtyDirect: (id: string, qty: number) => void;
    removeItem: (id: string) => void;
    onRequestDelete?: (id: string, name: string, sku: string) => void;
    isLoggedIn: boolean;
    userRole: string | null;
    updateItemDiscount: (id: string, field: 'd1' | 'd2', value: number) => void;
    onReplaceClick?: (id: string) => void;
    getItemBasePrice: (item: BulkItem) => number;
    getItemSalesResolution: (item: BulkItem) => SalesProductDiscountResolution;
    onApplyPromo?: (id: string) => void;
    updateItemCustomPrice?: (id: string, newPrice: number) => void;
    productDiscounts?: ProductDiscountRule[] | null;
}) {
    const isSalesUser = userRole === 'SALES' || userRole === 'ADMIN' || userRole === 'SUPER_ADMIN';
    const basePrice = getItemBasePrice(item);
    const d1 = item.salesDiscount1 || 0;
    const d2 = item.salesDiscount2 || 0;
    const combined = 1 - (1 - d1/100) * (1 - d2/100);
    const discountedPrice = basePrice - (basePrice * combined);
    const effectiveStock = item.stockStatus === 'READY' ? 1 : item.stockStatus === 'INDENT' ? 0 : (item.availableToSell || 0);
    const skuPromo = findApplicableProductDiscount(item.sku, effectiveStock, productDiscounts);
    const salesResolution = isSalesUser ? getItemSalesResolution(item) : null;
    const normalSalesBasePrice = salesResolution
        ? salesResolution.normalBasePrice
        : (item.price > 0 ? Math.ceil(item.price / 1000) * 1000 : 0);
    const isSalesBasePromoDiscounted =
        isSalesUser &&
        !isPlcOrVsd(item.category) &&
        !item.customPrice &&
        !!salesResolution?.isBasePriceDiscounted &&
        basePrice > 0 &&
        basePrice < normalSalesBasePrice;
    const isSalesPromoActiveOnRow =
        isSalesUser &&
        !isPlcOrVsd(item.category) &&
        !item.customPrice &&
        !!salesResolution?.promoApplied &&
        (isSalesBasePromoDiscounted || d1 > 0 || d2 > 0);
    const salesPromoSavingsPct =
        isSalesUser && normalSalesBasePrice > 0 && discountedPrice < normalSalesBasePrice
            ? Math.round(((normalSalesBasePrice - discountedPrice) / normalSalesBasePrice) * 100)
            : 0;
    const nonSalesSavingsPct =
        !isSalesUser && item.originalPrice && item.originalPrice > basePrice
            ? Math.round(((item.originalPrice - basePrice) / item.originalPrice) * 100)
            : 0;
    const normalSubtotal = (isSalesUser ? normalSalesBasePrice : (item.originalPrice || basePrice)) * item.qty;
    const finalSubtotal = Math.round(discountedPrice * item.qty);
    const showSubtotalStrike =
        basePrice > 0 &&
        normalSubtotal > finalSubtotal &&
        (isSalesUser
            ? (isSalesBasePromoDiscounted || d1 > 0 || d2 > 0)
            : (item.hasDiscount && ((isLoggedIn && item.isCustomerDiscount) || !!skuPromo)));

    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging
    } = useSortable({ id: item.customId });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 50 : undefined,
        opacity: isDragging ? 0.5 : 1,
    };

    return (
        <tr ref={setNodeRef} style={style} className={`hover:bg-gray-50/50 transition-colors ${isDragging ? 'bg-red-50/30' : ''}`}>
            <td className="px-2 py-3 text-center align-middle">
                <button
                    {...attributes}
                    {...listeners}
                    type="button"
                    className="p-1.5 text-gray-300 hover:text-gray-500 cursor-grab active:cursor-grabbing rounded hover:bg-gray-100 transition-colors inline-flex items-center justify-center"
                    title="Geser untuk mengurutkan"
                >
                    <GripVertical className="w-4 h-4" />
                </button>
            </td>
            <td className="px-3 py-2.5">
                <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 bg-gray-100 rounded-lg flex-shrink-0 relative overflow-hidden">
                        {item.image ? (
                            <Image src={item.image} alt={item.name} fill className="object-cover" />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center text-[9px] text-gray-400">No Img</div>
                        )}
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-gray-900 leading-tight break-words [overflow-wrap:anywhere]">{item.sku}</p>
                        <p className={`text-[11px] line-clamp-1 mt-0.5 leading-tight ${item.isNotFound ? 'text-red-500 font-medium' : 'text-gray-500'}`} title={item.name}>{item.name}</p>
                    </div>
                </div>
            </td>
            <td className="px-2.5 py-2.5">
                <div className="flex flex-col gap-1">
                    {!isSalesUser && item.hasDiscount && ((isLoggedIn && item.isCustomerDiscount) || skuPromo) && item.originalPrice && item.originalPrice > basePrice && (
                        <span className="text-[10px] text-gray-400 line-through leading-tight whitespace-nowrap">
                            Rp {item.originalPrice.toLocaleString("id-ID")}
                        </span>
                    )}
                    {isSalesBasePromoDiscounted && (
                        <span className="text-[10px] text-gray-400 line-through leading-tight whitespace-nowrap">
                            Rp {normalSalesBasePrice.toLocaleString("id-ID")}
                        </span>
                    )}
                    {isSalesUser && isPlcOrVsd(item.category) ? (
                        <div className="flex flex-col gap-1">
                            <div className="relative flex items-center">
                                <span className="absolute left-2 text-[11px] font-bold text-gray-400 select-none">Rp</span>
                                <input
                                    type="number"
                                    min={0}
                                    step={100}
                                    value={item.customPrice ? item.customPrice : ''}
                                    onChange={(e) => updateItemCustomPrice && updateItemCustomPrice(item.customId, e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)}
                                    placeholder="Wajib isi harga..."
                                    className={`w-full pl-7 pr-2 py-1 text-xs font-bold rounded-lg focus:bg-white focus:outline-none focus:ring-2 tabular-nums transition-all ${
                                        (!item.customPrice || item.customPrice <= 0)
                                            ? 'text-amber-800 bg-amber-50/80 border-2 border-amber-400 focus:ring-amber-500 focus:border-amber-500 shadow-sm'
                                            : 'text-red-600 bg-white border border-amber-300 focus:ring-amber-500 focus:border-amber-500 shadow-2xs'
                                    }`}
                                    title="Kustomisasi harga PLC / VSD (Wajib diisi oleh Sales & Admin)"
                                />
                            </div>
                            {(!item.customPrice || item.customPrice <= 0) ? (
                                <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded w-fit select-none border border-amber-300">
                                    ⚠️ Wajib Isi Harga
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded w-fit select-none border border-emerald-200">
                                    ✓ Kustom {item.category || "PLC/VSD"}
                                </span>
                            )}
                        </div>
                    ) : isPlcOrVsd(item.category) ? (
                        <div className="flex flex-col gap-0.5">
                            <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded w-fit">
                                Hubungi Sales (Harga Khusus)
                            </span>
                        </div>
                    ) : (
                        <div className="flex flex-col items-start gap-1">
                            <span className="text-[13px] font-semibold text-red-600 leading-tight whitespace-nowrap">
                                Rp {basePrice.toLocaleString("id-ID")}
                            </span>
                            {isSalesUser ? (
                                isSalesPromoActiveOnRow && salesResolution?.promoRule ? (
                                    <PromoBadge
                                        label={salesResolution.promoRule.badgeLabel}
                                        savingsPercent={salesPromoSavingsPct}
                                        size="xs"
                                    />
                                ) : skuPromo && onApplyPromo ? (
                                    <button
                                        type="button"
                                        onClick={() => onApplyPromo(item.customId)}
                                        className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 hover:bg-red-50 text-amber-800 hover:text-red-700 border border-amber-200 hover:border-red-200 transition-colors whitespace-nowrap"
                                        title={`Promo ${skuPromo.badgeLabel || "Promo"} aktif untuk SKU ini (saat ini memakai diskon sales). Klik untuk menerapkan harga promo.`}
                                    >
                                        Pakai {skuPromo.badgeLabel || "Promo"}
                                    </button>
                                ) : null
                            ) : (
                                skuPromo && item.hasDiscount && (
                                    <PromoBadge
                                        label={skuPromo.badgeLabel}
                                        savingsPercent={nonSalesSavingsPct}
                                        size="xs"
                                    />
                                )
                            )}
                        </div>
                    )}
                </div>
            </td>
            <td className="px-3 py-2.5">
                <div className="flex flex-col gap-1">
                    {item.customId.endsWith('-MERGE') ? (
                        <>
                            <span className="inline-flex items-center w-fit whitespace-nowrap text-[11px] font-medium px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                                Merged
                            </span>
                            <span className="text-[10px] text-purple-500/80 mt-0.5">Stock + No Stock</span>
                        </>
                    ) : item.stockStatus === 'READY' ? (
                        <>
                            <span className="inline-flex items-center w-fit whitespace-nowrap text-[11px] font-medium px-2 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200">
                                Stock
                            </span>
                            {!item.isCustom && (
                                <span className="text-[10px] text-gray-400 mt-0.5">Tersedia: {item.availableToSell}</span>
                            )}
                        </>
                    ) : (
                        <>
                            <span className="inline-flex items-center w-fit text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                                Indent
                            </span>
                            {item.isNotFound ? (
                                <span className="text-[10px] text-red-500 font-bold">Tidak Tersedia</span>
                            ) : item.isCustom && (
                                <span className="text-[10px] text-gray-400">Produk Kustom</span>
                            )}
                        </>
                    )}
                </div>
            </td>
            <td className="px-2 py-2.5">
                <div className="flex items-center justify-center gap-1">
                    <button
                        onClick={() => updateQty(item.customId, -1)}
                        className="w-7 h-7 rounded-lg bg-gray-100 hover:bg-gray-200 border border-gray-200/80 flex items-center justify-center transition-colors flex-shrink-0 shadow-2xs active:scale-95"
                    >
                        <Minus className="w-3.5 h-3.5 text-gray-700" />
                    </button>
                    <input
                        type="number"
                        min={1}
                        value={item.qty}
                        onChange={(e) => updateQtyDirect(item.customId, parseInt(e.target.value))}
                        onFocus={(e) => e.target.select()}
                        onClick={(e) => (e.target as HTMLInputElement).select()}
                        className="w-11 text-center text-xs font-bold text-gray-900 tabular-nums border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-red-500 focus:border-red-500 py-1 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none shadow-2xs"
                    />
                    <button
                        onClick={() => updateQty(item.customId, 1)}
                        className="w-7 h-7 rounded-lg bg-gray-100 hover:bg-gray-200 border border-gray-200/80 flex items-center justify-center transition-colors flex-shrink-0 shadow-2xs active:scale-95"
                    >
                        <Plus className="w-3.5 h-3.5 text-gray-700" />
                    </button>
                </div>
            </td>
            {userRole === 'SALES' && (
                <>
                    <td className="px-1.5 py-2.5">
                        <Input 
                            type="number"
                            className="h-8 text-xs font-bold text-center px-1.5 border border-gray-200 rounded-lg bg-white shadow-2xs focus-visible:ring-1 focus-visible:ring-red-500 max-w-[64px] mx-auto"
                            value={item.salesDiscount1 || ''}
                            onChange={(e) => updateItemDiscount(item.customId, 'd1', parseFloat(e.target.value) || 0)}
                            placeholder="%"
                        />
                    </td>
                    <td className="px-1.5 py-2.5">
                        <Input 
                            type="number"
                            className="h-8 text-xs font-bold text-center px-1.5 border border-gray-200 rounded-lg bg-white shadow-2xs focus-visible:ring-1 focus-visible:ring-red-500 max-w-[64px] mx-auto"
                            value={item.salesDiscount2 || ''}
                            onChange={(e) => updateItemDiscount(item.customId, 'd2', parseFloat(e.target.value) || 0)}
                            placeholder="%"
                        />
                    </td>
                </>
            )}
            <td className="px-2 py-2.5 text-right">
                <div className="flex flex-col items-end">
                    {showSubtotalStrike && (
                        <span className="text-[10px] text-gray-400 line-through tabular-nums whitespace-nowrap leading-tight">
                            Rp {Math.round(normalSubtotal).toLocaleString("id-ID")}
                        </span>
                    )}
                    <span className="text-[13px] font-bold text-gray-900 tabular-nums whitespace-nowrap">
                        {basePrice > 0 ? `Rp ${finalSubtotal.toLocaleString("id-ID")}` : '-'}
                    </span>
                </div>
            </td>
            <td className="px-1.5 py-2.5 text-center">
                <div className="flex items-center justify-center gap-1">
                    {onReplaceClick && (
                        <button
                            onClick={() => onReplaceClick(item.customId)}
                            title="Ganti Produk"
                            className="p-1 rounded-md text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors"
                        >
                            <RotateCw className="w-3.5 h-3.5" />
                        </button>
                    )}
                    <button
                        onClick={() => onRequestDelete ? onRequestDelete(item.customId, item.name, item.sku) : removeItem(item.customId)}
                        title="Hapus Produk"
                        className="p-1 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                    </button>
                </div>
            </td>
        </tr>
    );
}
