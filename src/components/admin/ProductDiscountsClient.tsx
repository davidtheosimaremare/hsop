"use client";

import React, { useState, useEffect, useRef, useMemo, useId } from "react";
import Image from "next/image";
import Link from "next/link";
import { toast } from "sonner";
import {
    Percent,
    Plus,
    Search,
    Trash2,
    Pencil,
    PackageCheck,
    Clock,
    Layers,
    Tag,
    CheckCircle2,
    XCircle,
    CalendarClock,
    AlertTriangle,
    X,
    Loader2,
    Sparkles,
    ArrowRight,
    Info,
    ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type { DiscountRule } from "@prisma/client";
import {
    type ProductDiscountRule,
    type ProductDiscountType,
    type ProductDiscountStockCondition,
    type ProductDiscountApplyMode,
    type ProductDiscountStatus,
    type CategoryMapping,
    type HidePriceRules,
    getProductDiscountStatus,
    getJakartaDateString,
    parseStringDiscount,
    computeCombinedDiscountPercent,
    applyProductDiscountToPrice,
    calculatePriceInfo,
    matchesProductDiscountStock,
} from "@/lib/pricing";
import {
    type ProductDiscountWithProduct,
    type ProductDiscountProductMeta,
    getProductDiscountsWithProducts,
    searchProductsForDiscount,
    saveProductDiscountRules,
    toggleProductDiscountRule,
    deleteProductDiscountRule,
    convertAllProductDiscountsToStack,
} from "@/app/actions/product-discounts";

interface ProductDiscountsClientProps {
    initialItems: ProductDiscountWithProduct[];
    categoryMappings?: CategoryMapping[];
    discountRules?: DiscountRule[];
    hidePriceRules?: HidePriceRules | null;
}

const QUICK_BADGE_LABELS = ["Promo", "Flash Sale", "Cuci Gudang", "Special Price", "Clearance"];

const formatRp = (val: number) =>
    new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Math.round(val));

const toShopPrice = (dpp: number) => Math.ceil(Number((dpp * 1.11).toFixed(2)) / 1000) * 1000;

function getStockConditionMeta(cond: ProductDiscountStockCondition) {
    switch (cond) {
        case "READY_ONLY":
            return {
                label: "Ready Stock Saja",
                shortLabel: "Ready Saja",
                className: "bg-emerald-50 text-emerald-700 border-emerald-200",
                icon: PackageCheck,
            };
        case "INDENT_ONLY":
            return {
                label: "Indent Saja",
                shortLabel: "Indent Saja",
                className: "bg-sky-50 text-sky-700 border-sky-200",
                icon: Clock,
            };
        default:
            return {
                label: "Ready & Indent",
                shortLabel: "Ready & Indent",
                className: "bg-violet-50 text-violet-700 border-violet-200",
                icon: Layers,
            };
    }
}

function getApplyModeMeta(mode: ProductDiscountApplyMode) {
    switch (mode) {
        case "STACK":
            return { label: "Gabung (+ Default/Customer)", desc: "Rekomendasi: potongan/harga promo tetap kena diskon default LP/CP atau diskon VIP customer" };
        case "BEST_PRICE":
            return { label: "Gabung (+ Default/Customer)", desc: "Potongan/harga promo digabung dengan diskon default LP/CP atau diskon VIP customer" };
        default:
            return { label: "Harga Nett Final (Override)", desc: "Harga promo langsung jadi harga final tanpa tambahan diskon default/customer" };
    }
}

function getStatusBadge(status: ProductDiscountStatus) {
    switch (status) {
        case "ACTIVE":
            return {
                label: "Aktif",
                className: "bg-emerald-100 text-emerald-800 border-emerald-200",
                icon: CheckCircle2,
            };
        case "SCHEDULED":
            return {
                label: "Terjadwal",
                className: "bg-amber-100 text-amber-800 border-amber-200",
                icon: CalendarClock,
            };
        case "EXPIRED":
            return {
                label: "Berakhir",
                className: "bg-rose-100 text-rose-700 border-rose-200",
                icon: Clock,
            };
        default:
            return {
                label: "Nonaktif",
                className: "bg-slate-100 text-slate-600 border-slate-200",
                icon: XCircle,
            };
    }
}

export default function ProductDiscountsClient({
    initialItems,
    categoryMappings = [],
    discountRules = [],
    hidePriceRules = null,
}: ProductDiscountsClientProps) {
    const [items, setItems] = useState<ProductDiscountWithProduct[]>(initialItems);
    const [isRefreshing, setIsRefreshing] = useState(false);

    // Filter & search state
    const [searchTerm, setSearchTerm] = useState("");
    const [statusFilter, setStatusFilter] = useState<"ALL" | ProductDiscountStatus>("ALL");
    const [stockFilter, setStockFilter] = useState<"ALL_FILTER" | ProductDiscountStockCondition>("ALL_FILTER");
    const [typeFilter, setTypeFilter] = useState<"ALL" | ProductDiscountType>("ALL");

    // Modal state (native <dialog>)
    const formDialogRef = useRef<HTMLDialogElement>(null);
    const deleteDialogRef = useRef<HTMLDialogElement>(null);
    const [editingRule, setEditingRule] = useState<ProductDiscountRule | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<ProductDiscountWithProduct | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);

    // Form state
    const [skuQuery, setSkuQuery] = useState("");
    const [skuResults, setSkuResults] = useState<ProductDiscountProductMeta[]>([]);
    const [isSearchingSku, setIsSearchingSku] = useState(false);
    const [showSkuDropdown, setShowSkuDropdown] = useState(false);
    const [selectedProducts, setSelectedProducts] = useState<ProductDiscountProductMeta[]>([]);

    const [discountType, setDiscountType] = useState<ProductDiscountType>("PERCENTAGE");
    const [percentageInput, setPercentageInput] = useState("");
    const [nominalInput, setNominalInput] = useState("");
    const [priceIncludesPPN, setPriceIncludesPPN] = useState<boolean>(false);
    const [stockCondition, setStockCondition] = useState<ProductDiscountStockCondition>("READY_ONLY");
    const [applyMode, setApplyMode] = useState<ProductDiscountApplyMode>("STACK");
    const [isConvertingMode, setIsConvertingMode] = useState(false);
    const [badgeLabel, setBadgeLabel] = useState("Promo");
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [isActive, setIsActive] = useState(true);
    const [note, setNote] = useState("");

    // Post-interaction validation tracking
    const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
    const [submitAttempted, setSubmitAttempted] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const skuSearchWrapperRef = useRef<HTMLDivElement>(null);
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const tableCaptionId = useId();
    const formDialogTitleId = useId();
    const deleteDialogTitleId = useId();

    const todayJakarta = useMemo(() => getJakartaDateString(), []);

    // Refresh list from server
    const refreshList = async () => {
        setIsRefreshing(true);
        try {
            const fresh = await getProductDiscountsWithProducts();
            setItems(fresh);
        } catch {
            toast.error("Gagal memuat ulang daftar diskon produk.");
        } finally {
            setIsRefreshing(false);
        }
    };

    // Debounced live SKU search
    useEffect(() => {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        const trimmed = skuQuery.trim();
        if (trimmed.length < 2) {
            setSkuResults([]);
            setIsSearchingSku(false);
            return;
        }
        setIsSearchingSku(true);
        debounceRef.current = setTimeout(async () => {
            const res = await searchProductsForDiscount(trimmed);
            setSkuResults(res);
            setIsSearchingSku(false);
            setShowSkuDropdown(true);
        }, 250);

        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
        };
    }, [skuQuery]);

    // Close SKU dropdown on outside click
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (skuSearchWrapperRef.current && !skuSearchWrapperRef.current.contains(e.target as Node)) {
                setShowSkuDropdown(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    // Fallback light-dismiss for browsers without native <dialog closedby="any">
    const attachLightDismiss = (dialog: HTMLDialogElement | null, onClose: () => void) => {
        if (!dialog) return undefined;
        let pressedOutside = false;
        const isOutside = (e: PointerEvent) => {
            const r = dialog.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        const onPointerDown = (e: PointerEvent) => {
            pressedOutside = isOutside(e);
        };
        const onPointerUp = (e: PointerEvent) => {
            if (pressedOutside && isOutside(e)) {
                onClose();
            }
        };
        dialog.addEventListener("pointerdown", onPointerDown);
        dialog.addEventListener("pointerup", onPointerUp);
        return () => {
            dialog.removeEventListener("pointerdown", onPointerDown);
            dialog.removeEventListener("pointerup", onPointerUp);
        };
    };

    useEffect(() => {
        const cleanupForm = attachLightDismiss(formDialogRef.current, () => closeFormDialog());
        const cleanupDelete = attachLightDismiss(deleteDialogRef.current, () => closeDeleteDialog());
        return () => {
            cleanupForm?.();
            cleanupDelete?.();
        };
    }, []);

    // Stats KPI
    const stats = useMemo(() => {
        let active = 0;
        let scheduled = 0;
        let expired = 0;
        let readyOnly = 0;
        let readyAndIndent = 0;

        for (const item of items) {
            const st = getProductDiscountStatus(item.rule, todayJakarta);
            if (st === "ACTIVE") active++;
            else if (st === "SCHEDULED") scheduled++;
            else if (st === "EXPIRED") expired++;

            if (item.rule.stockCondition === "READY_ONLY") readyOnly++;
            else readyAndIndent++;
        }
        return { total: items.length, active, scheduled, expired, readyOnly, readyAndIndent };
    }, [items, todayJakarta]);

    // Filtered rows
    const filteredItems = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return items.filter(({ rule, product }) => {
            const status = getProductDiscountStatus(rule, todayJakarta);
            if (statusFilter !== "ALL" && status !== statusFilter) return false;
            if (stockFilter !== "ALL_FILTER" && rule.stockCondition !== stockFilter) return false;
            if (typeFilter !== "ALL" && rule.discountType !== typeFilter) return false;

            if (q) {
                const hay = [
                    rule.sku,
                    product?.name || "",
                    product?.category || "",
                    product?.brand || "",
                    rule.badgeLabel || "",
                    rule.note || "",
                ]
                    .join(" ")
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [items, searchTerm, statusFilter, stockFilter, typeFilter, todayJakarta]);

    // Modal openers / closers
    const resetForm = () => {
        setEditingRule(null);
        setSkuQuery("");
        setSkuResults([]);
        setShowSkuDropdown(false);
        setSelectedProducts([]);
        setDiscountType("PERCENTAGE");
        setPercentageInput("");
        setNominalInput("");
        setPriceIncludesPPN(false);
        setStockCondition("READY_ONLY");
        setApplyMode("STACK");
        setBadgeLabel("Promo");
        setStartDate("");
        setEndDate("");
        setIsActive(true);
        setNote("");
        setTouchedFields({});
        setSubmitAttempted(false);
        setFormError(null);
    };

    const openCreateModal = () => {
        resetForm();
        formDialogRef.current?.showModal();
    };

    const openEditModal = (item: ProductDiscountWithProduct) => {
        resetForm();
        const { rule, product } = item;
        setEditingRule(rule);
        setSelectedProducts(
            product
                ? [product]
                : [
                      {
                          id: rule.id,
                          sku: rule.sku,
                          name: rule.sku,
                          price: 0,
                          availableToSell: 0,
                          image: null,
                          category: null,
                          brand: null,
                          isVisible: true,
                      },
                  ]
        );
        setDiscountType(rule.discountType);
        if (rule.discountType === "PERCENTAGE") {
            setPercentageInput(rule.discountFormula || String(rule.discountValue));
        } else {
            setNominalInput(String(rule.discountValue));
        }
        setPriceIncludesPPN(!!rule.priceIncludesPPN);
        setStockCondition(rule.stockCondition);
        setApplyMode(rule.applyMode || "STACK");
        setBadgeLabel(rule.badgeLabel || "");
        setStartDate(rule.startDate || "");
        setEndDate(rule.endDate || "");
        setIsActive(rule.isActive);
        setNote(rule.note || "");
        formDialogRef.current?.showModal();
    };

    const closeFormDialog = () => {
        if (formDialogRef.current?.open) {
            formDialogRef.current.close();
        }
    };

    const openDeleteDialog = (item: ProductDiscountWithProduct) => {
        setDeleteTarget(item);
        deleteDialogRef.current?.showModal();
    };

    const closeDeleteDialog = () => {
        if (deleteDialogRef.current?.open) {
            deleteDialogRef.current.close();
        }
        setDeleteTarget(null);
    };

    // SKU selection helpers
    const handleSelectProduct = (prod: ProductDiscountProductMeta) => {
        if (editingRule) {
            setSelectedProducts([prod]);
        } else {
            setSelectedProducts((prev) => {
                if (prev.some((p) => p.sku.toUpperCase() === prod.sku.toUpperCase())) return prev;
                return [...prev, prod];
            });
        }
        setSkuQuery("");
        setSkuResults([]);
        setShowSkuDropdown(false);
        setFormError(null);
    };

    const handleRemoveSelectedProduct = (sku: string) => {
        setSelectedProducts((prev) => prev.filter((p) => p.sku.toUpperCase() !== sku.toUpperCase()));
    };

    // Validation logic (post-interaction)
    const fieldErrors = useMemo(() => {
        const errs: Record<string, string> = {};
        if (selectedProducts.length === 0) {
            errs.sku = "Pilih minimal 1 SKU produk.";
        }
        if (discountType === "PERCENTAGE") {
            const parsed = parseStringDiscount(percentageInput);
            if (!percentageInput.trim() || parsed.length === 0) {
                errs.discountValue = "Masukkan persentase valid, contoh: 10 atau 10+5.";
            } else if (parsed.some((p) => p <= 0 || p >= 100)) {
                errs.discountValue = "Setiap persentase harus di antara 0,1% hingga 99,9%.";
            }
        } else {
            const num = parseFloat(nominalInput.replace(/[^0-9]/g, ""));
            if (!nominalInput.trim() || isNaN(num) || num <= 0) {
                errs.discountValue =
                    discountType === "FIXED_AMOUNT"
                        ? "Masukkan nominal potongan harga lebih dari Rp 0."
                        : "Masukkan harga promo lebih dari Rp 0.";
            } else if (selectedProducts.length === 1 && selectedProducts[0].price > 0) {
                const comparePrice = priceIncludesPPN
                    ? toShopPrice(selectedProducts[0].price)
                    : selectedProducts[0].price;
                if (num >= comparePrice) {
                    errs.discountValue =
                        discountType === "FIXED_PRICE"
                            ? `Harga promo harus lebih rendah dari harga normal (Rp ${formatRp(comparePrice)}).`
                            : `Potongan harga harus lebih kecil dari harga normal (Rp ${formatRp(comparePrice)}).`;
                }
            }
        }
        if (startDate && endDate && startDate > endDate) {
            errs.endDate = "Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.";
        }
        return errs;
    }, [selectedProducts, discountType, percentageInput, nominalInput, priceIncludesPPN, startDate, endDate]);

    const showFieldError = (field: string) => (submitAttempted || touchedFields[field]) && fieldErrors[field];

    // Live simulation preview for the first selected product
    const previewCalculation = useMemo(() => {
        const sample = selectedProducts[0];
        if (!sample || sample.price <= 0) return null;

        const numericVal =
            discountType === "PERCENTAGE"
                ? computeCombinedDiscountPercent(percentageInput)
                : parseFloat(nominalInput.replace(/[^0-9]/g, "")) || 0;

        const previewRule: ProductDiscountRule = {
            id: "preview",
            sku: sample.sku,
            discountType,
            discountValue: numericVal,
            discountFormula: discountType === "PERCENTAGE" ? percentageInput.trim() : undefined,
            priceIncludesPPN: discountType === "PERCENTAGE" ? false : priceIncludesPPN,
            stockCondition,
            applyMode,
            badgeLabel: badgeLabel.trim() || "Promo",
            startDate: startDate || null,
            endDate: endDate || null,
            isActive: true,
            createdAt: "",
            updatedAt: "",
        };

        const normalDpp = sample.price;
        const normalShop = toShopPrice(normalDpp);
        const readyPriceInfo = calculatePriceInfo(
            normalDpp,
            sample.category || null,
            null,
            categoryMappings,
            100,
            discountRules,
            sample.brand || null,
            hidePriceRules,
            true,
            sample.sku,
            sample.name,
            null,
            [previewRule]
        );
        const indentPriceInfo = calculatePriceInfo(
            normalDpp,
            sample.category || null,
            null,
            categoryMappings,
            0,
            discountRules,
            sample.brand || null,
            hidePriceRules,
            true,
            sample.sku,
            sample.name,
            null,
            [previewRule]
        );
        const promo = applyProductDiscountToPrice(normalDpp, previewRule, 1.11);

        const readyApplies = stockCondition === "READY_ONLY" || stockCondition === "ALL";
        const indentApplies = stockCondition === "INDENT_ONLY" || stockCondition === "ALL";
        const readyNormalShop = readyPriceInfo.originalPriceWithPPN;
        const indentNormalShop = indentPriceInfo.originalPriceWithPPN;
        const savingsPct = readyApplies
            ? (readyPriceInfo.savingsPercent || 0)
            : readyNormalShop > 0 && promo.discountedWithPPN < readyNormalShop
            ? Math.round(((readyNormalShop - promo.discountedWithPPN) / readyNormalShop) * 100)
            : 0;
        const indentSavingsPct = indentApplies
            ? (indentPriceInfo.savingsPercent || 0)
            : indentNormalShop > 0 && promo.discountedWithPPN < indentNormalShop
            ? Math.round(((indentNormalShop - promo.discountedWithPPN) / indentNormalShop) * 100)
            : 0;
        const defaultReadyShop = readyPriceInfo.prePromoPriceWithPPN ?? readyNormalShop;
        const defaultBeatsPromo =
            readyApplies &&
            numericVal > 0 &&
            !readyPriceInfo.isProductDiscount &&
            defaultReadyShop < normalShop;
        const readyHasValidDiscount = readyApplies && readyPriceInfo.hasDiscount;
        const indentHasValidDiscount = indentApplies && indentPriceInfo.hasDiscount;

        return {
            sample,
            normalDpp,
            normalShop,
            readyNormalShop,
            indentNormalShop,
            defaultReadyShop,
            defaultRuleName: readyPriceInfo.ruleName,
            defaultBeatsPromo,
            promoDpp: readyApplies ? readyPriceInfo.discountedPrice : promo.discountedBase,
            promoShop: readyApplies ? readyPriceInfo.discountedPriceWithPPN : promo.discountedWithPPN,
            indentPromoDpp: indentApplies ? indentPriceInfo.discountedPrice : promo.discountedBase,
            indentPromoShop: indentApplies ? indentPriceInfo.discountedPriceWithPPN : promo.discountedWithPPN,
            readyApplies,
            indentApplies,
            readyHasValidDiscount,
            indentHasValidDiscount,
            savingsPct,
            indentSavingsPct,
            hasValidDiscount:
                readyHasValidDiscount ||
                indentHasValidDiscount ||
                promo.discountedWithPPN < normalShop,
        };
    }, [selectedProducts, discountType, percentageInput, nominalInput, priceIncludesPPN, stockCondition, applyMode, badgeLabel, startDate, endDate, categoryMappings, discountRules, hidePriceRules]);

    // Submit handler
    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitAttempted(true);
        setFormError(null);

        if (Object.keys(fieldErrors).length > 0) {
            const firstErr = Object.values(fieldErrors)[0];
            setFormError(firstErr);
            return;
        }

        setIsSaving(true);
        const numericVal =
            discountType === "PERCENTAGE"
                ? computeCombinedDiscountPercent(percentageInput)
                : Math.round(parseFloat(nominalInput.replace(/[^0-9]/g, "")) || 0);

        const res = await saveProductDiscountRules({
            id: editingRule?.id,
            skus: selectedProducts.map((p) => p.sku),
            discountType,
            discountValue: numericVal,
            discountFormula: discountType === "PERCENTAGE" ? percentageInput.trim() : undefined,
            priceIncludesPPN: discountType === "PERCENTAGE" ? false : priceIncludesPPN,
            stockCondition,
            applyMode,
            badgeLabel: badgeLabel.trim() || undefined,
            startDate: startDate || null,
            endDate: endDate || null,
            isActive,
            note: note.trim() || undefined,
        });

        setIsSaving(false);

        if (res.success) {
            toast.success(
                editingRule
                    ? `Diskon untuk SKU ${selectedProducts[0].sku} berhasil diperbarui.`
                    : `Diskon berhasil disimpan untuk ${res.savedCount || selectedProducts.length} SKU.`
            );
            closeFormDialog();
            await refreshList();
        } else {
            setFormError(res.error || "Gagal menyimpan diskon produk.");
            toast.error(res.error || "Gagal menyimpan diskon produk.");
        }
    };

    const handleToggleActive = async (item: ProductDiscountWithProduct) => {
        const nextActive = !item.rule.isActive;
        // Optimistic update
        setItems((prev) =>
            prev.map((it) =>
                it.rule.id === item.rule.id ? { ...it, rule: { ...it.rule, isActive: nextActive } } : it
            )
        );
        const res = await toggleProductDiscountRule(item.rule.id, nextActive);
        if (res.success) {
            toast.success(nextActive ? `Diskon SKU ${item.rule.sku} diaktifkan.` : `Diskon SKU ${item.rule.sku} dinonaktifkan.`);
        } else {
            toast.error(res.error || "Gagal mengubah status.");
            await refreshList();
        }
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        setIsDeleting(true);
        const targetSku = deleteTarget.rule.sku;
        const res = await deleteProductDiscountRule(deleteTarget.rule.id);
        setIsDeleting(false);
        if (res.success) {
            toast.success(`Aturan diskon SKU ${targetSku} berhasil dihapus.`);
            closeDeleteDialog();
            await refreshList();
        } else {
            toast.error(res.error || "Gagal menghapus aturan diskon.");
        }
    };

    const overrideRuleCount = useMemo(
        () => items.filter((it) => it.rule.applyMode === "OVERRIDE").length,
        [items]
    );

    const handleConvertAllToStack = async () => {
        setIsConvertingMode(true);
        const res = await convertAllProductDiscountsToStack();
        setIsConvertingMode(false);
        if (res.success) {
            toast.success(
                `Berhasil mengubah ${res.updatedCount || 0} aturan ke mode Gabung (+ Diskon Default / Customer).`
            );
            await refreshList();
        } else {
            toast.error(res.error || "Gagal memperbarui mode diskon.");
        }
    };

    return (
        <div className="space-y-6">
            {/* Native <dialog> modal scroll-chaining containment */}
            <style jsx global>{`
                dialog.admin-modal-dialog:modal {
                    overscroll-behavior: contain;
                }
                dialog.admin-modal-dialog::backdrop {
                    background: rgb(15 23 42 / 0.55);
                    backdrop-filter: blur(3px);
                    overflow: hidden;
                    overscroll-behavior: contain;
                }
            `}</style>

            {/* ── Top Header ── */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
                <div>
                    <div className="flex items-center gap-2.5">
                        <span className="p-2 bg-red-50 text-red-600 rounded-xl border border-red-100">
                            <Percent className="w-5 h-5" />
                        </span>
                        <div>
                            <h1 className="text-xl md:text-2xl font-black text-slate-900 tracking-tight">
                                Diskon Produk (Per SKU)
                            </h1>
                            <p className="text-xs md:text-sm text-slate-500 mt-0.5">
                                Atur diskon persentase, potongan nominal, atau harga promo per SKU dengan kondisi stok Ready Stock atau Indent.
                            </p>
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <Button
                        asChild
                        variant="outline"
                        className="h-10 px-3.5 rounded-xl border-slate-200 text-slate-700 hover:bg-slate-50 font-bold text-xs"
                    >
                        <Link href="/admin/products/default-discounts">
                            Diskon Default Kategori
                        </Link>
                    </Button>
                    <Button
                        type="button"
                        onClick={openCreateModal}
                        className="h-10 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-sm inline-flex items-center gap-1.5"
                    >
                        <Plus className="w-4 h-4" />
                        Tambah Diskon SKU
                    </Button>
                </div>
            </div>

            {overrideRuleCount > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-xs text-amber-900">
                    <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>
                            Ada <strong>{overrideRuleCount} aturan diskon</strong> yang masih memakai mode <strong>Harga Nett Final (Override)</strong> sehingga tidak digabung dengan diskon default LP/CP atau diskon customer. Klik tombol di samping jika ingin menggabungkan semuanya dengan diskon default / customer.
                        </span>
                    </div>
                    <Button
                        type="button"
                        size="sm"
                        disabled={isConvertingMode}
                        onClick={handleConvertAllToStack}
                        className="h-8 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0"
                    >
                        {isConvertingMode ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                        ) : null}
                        Gabungkan Semua (+ Default/Customer)
                    </Button>
                </div>
            )}

            {/* ── Summary KPI Cards ── */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Promo SKU</span>
                    <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-2xl font-black text-slate-900 tabular-nums">{stats.total}</span>
                        <span className="text-xs text-slate-400 font-medium">SKU terdaftar</span>
                    </div>
                </div>

                <div className="bg-gradient-to-br from-emerald-50 to-white border border-emerald-200/80 rounded-2xl p-4 shadow-2xs">
                    <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">Sedang Aktif</span>
                    <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-2xl font-black text-emerald-900 tabular-nums">{stats.active}</span>
                        <span className="text-xs text-emerald-600 font-semibold">
                            {stats.scheduled > 0 ? `+ ${stats.scheduled} terjadwal` : "tayang di shop"}
                        </span>
                    </div>
                </div>

                <div className="bg-gradient-to-br from-amber-50 to-white border border-amber-200/80 rounded-2xl p-4 shadow-2xs">
                    <span className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">Khusus Ready Stock</span>
                    <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-2xl font-black text-amber-900 tabular-nums">{stats.readyOnly}</span>
                        <span className="text-xs text-amber-700 font-medium">hanya stok tersedia</span>
                    </div>
                </div>

                <div className="bg-gradient-to-br from-violet-50 to-white border border-violet-200/80 rounded-2xl p-4 shadow-2xs">
                    <span className="text-[11px] font-bold text-violet-800 uppercase tracking-wider">Termasuk Indent</span>
                    <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-2xl font-black text-violet-900 tabular-nums">{stats.readyAndIndent}</span>
                        <span className="text-xs text-violet-700 font-medium">ready &amp; indent</span>
                    </div>
                </div>
            </div>

            {/* ── Info How It Works ── */}
            <div className="flex items-start gap-3 bg-blue-50/70 border border-blue-200/70 rounded-2xl p-4">
                <Info className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                <div className="text-xs text-blue-900/90 space-y-1 leading-relaxed">
                    <p className="font-bold text-blue-950">Skema Diskon Produk Otomatis &amp; Split Ready/Indent</p>
                    <p>
                        Jika kondisi diset <strong>Ready Stock Saja</strong> dan pembeli memesan melebihi stok tersedia, sistem otomatis memberi harga promo untuk unit yang <strong>Ready Stock</strong> dan harga normal untuk sisa unit <strong>Indent</strong> (berlaku di Halaman Produk, Keranjang, dan Bulk Order).
                    </p>
                </div>
            </div>

            {/* ── Filter & Search Bar ── */}
            <search className="block bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                    <div className="md:col-span-5 relative">
                        <label htmlFor="discount-search" className="sr-only">
                            Cari SKU, nama produk, atau label promo
                        </label>
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <Input
                            id="discount-search"
                            type="search"
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Cari SKU, nama produk, brand, atau label promo..."
                            className="pl-9 h-10 rounded-xl text-sm border-slate-200"
                        />
                    </div>

                    <div className="md:col-span-2">
                        <label htmlFor="filter-status" className="sr-only">Filter Status</label>
                        <select
                            id="filter-status"
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value as any)}
                            className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                        >
                            <option value="ALL">Semua Status</option>
                            <option value="ACTIVE">Aktif</option>
                            <option value="SCHEDULED">Terjadwal</option>
                            <option value="EXPIRED">Berakhir</option>
                            <option value="INACTIVE">Nonaktif</option>
                        </select>
                    </div>

                    <div className="md:col-span-3">
                        <label htmlFor="filter-stock" className="sr-only">Filter Kondisi Stok</label>
                        <select
                            id="filter-stock"
                            value={stockFilter}
                            onChange={(e) => setStockFilter(e.target.value as any)}
                            className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                        >
                            <option value="ALL_FILTER">Semua Kondisi Stok</option>
                            <option value="READY_ONLY">Ready Stock Saja</option>
                            <option value="ALL">Ready Stock &amp; Indent</option>
                            <option value="INDENT_ONLY">Indent Saja</option>
                        </select>
                    </div>

                    <div className="md:col-span-2">
                        <label htmlFor="filter-type" className="sr-only">Filter Jenis Diskon</label>
                        <select
                            id="filter-type"
                            value={typeFilter}
                            onChange={(e) => setTypeFilter(e.target.value as any)}
                            className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                        >
                            <option value="ALL">Semua Jenis</option>
                            <option value="PERCENTAGE">Persentase (%)</option>
                            <option value="FIXED_AMOUNT">Potongan (Rp)</option>
                            <option value="FIXED_PRICE">Harga Promo (Rp)</option>
                        </select>
                    </div>
                </div>
            </search>

            {/* ── Main List / Responsive Semantic Data Table ── */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
                    <h2 id={tableCaptionId} className="text-sm font-bold text-slate-800">
                        Daftar Diskon Produk ({filteredItems.length}
                        {filteredItems.length !== items.length ? ` dari ${items.length}` : ""})
                    </h2>
                    {isRefreshing && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Memperbarui...
                        </span>
                    )}
                </div>

                {filteredItems.length === 0 ? (
                    <div className="py-16 px-6 text-center">
                        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                            <Percent className="w-6 h-6" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-800">
                            {items.length === 0 ? "Belum ada diskon produk" : "Tidak ada diskon yang cocok dengan filter"}
                        </h3>
                        <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                            {items.length === 0
                                ? "Tambahkan SKU produk pertama untuk mulai membuat promo harga persentase, potongan nominal, atau harga spesial."
                                : "Coba ubah kata kunci pencarian atau reset filter di atas."}
                        </p>
                        {items.length === 0 && (
                            <Button
                                type="button"
                                onClick={openCreateModal}
                                className="mt-4 h-9 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs inline-flex items-center gap-1.5"
                            >
                                <Plus className="w-4 h-4" />
                                Tambah Diskon SKU Pertama
                            </Button>
                        )}
                    </div>
                ) : (
                    <>
                        {/* Desktop Semantic Scrollable Table */}
                        <div
                            tabIndex={0}
                            role="region"
                            aria-labelledby={tableCaptionId}
                            className="hidden md:block overflow-x-auto max-h-[70vh]"
                        >
                            <table className="w-full text-left border-separate border-spacing-0">
                                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs">
                                    <tr>
                                        <th scope="col" className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                                            Produk &amp; SKU
                                        </th>
                                        <th scope="col" className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                                            Stok &amp; Kondisi
                                        </th>
                                        <th scope="col" className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                                            Skema Diskon
                                        </th>
                                        <th scope="col" className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                                            Simulasi Harga Shop (+PPN)
                                        </th>
                                        <th scope="col" className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                                            Periode &amp; Status
                                        </th>
                                        <th scope="col" className="px-4 py-3 text-right text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                                            Aksi
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {filteredItems.map((item) => {
                                        const { rule, product } = item;
                                        const status = getProductDiscountStatus(rule, todayJakarta);
                                        const statusMeta = getStatusBadge(status);
                                        const StatusIcon = statusMeta.icon;
                                        const condMeta = getStockConditionMeta(rule.stockCondition);
                                        const CondIcon = condMeta.icon;
                                        const applyMeta = getApplyModeMeta(rule.applyMode || "OVERRIDE");

                                        const normalDpp = product?.price || 0;
                                        const normalShop = toShopPrice(normalDpp);
                                        const stockVal = product?.availableToSell ?? 0;
                                        const livePriceInfo = product && normalDpp > 0
                                            ? calculatePriceInfo(
                                                  normalDpp,
                                                  product.category || null,
                                                  null,
                                                  categoryMappings,
                                                  stockVal,
                                                  discountRules,
                                                  product.brand || null,
                                                  hidePriceRules,
                                                  true,
                                                  product.sku,
                                                  product.name,
                                                  null,
                                                  [rule]
                                              )
                                            : null;
                                        const calc = normalDpp > 0 ? applyProductDiscountToPrice(normalDpp, rule, 1.11) : null;
                                        const displayNormalShop = livePriceInfo ? livePriceInfo.originalPriceWithPPN : normalShop;
                                        const effectiveShopPrice = livePriceInfo ? livePriceInfo.discountedPriceWithPPN : (calc?.discountedWithPPN || normalShop);
                                        const effectiveDppPrice = livePriceInfo ? livePriceInfo.discountedPrice : (calc?.discountedBase || normalDpp);
                                        const savingsPct = livePriceInfo
                                            ? (livePriceInfo.savingsPercent || 0)
                                            : displayNormalShop > 0 && effectiveShopPrice < displayNormalShop
                                            ? Math.round(((displayNormalShop - effectiveShopPrice) / displayNormalShop) * 100)
                                            : 0;
                                        const readyWarning = rule.stockCondition === "READY_ONLY" && stockVal <= 0 && status === "ACTIVE";
                                        const indentOnlyWarning = rule.stockCondition === "INDENT_ONLY" && stockVal > 0 && status === "ACTIVE";
                                        const isHiddenProduct = product ? !product.isVisible : true;
                                        const isHiddenPrice = !!livePriceInfo?.isHidden;
                                        const stockMatchesNow = product ? matchesProductDiscountStock(rule, stockVal) : false;
                                        const isDefaultCheaper =
                                            status === "ACTIVE" &&
                                            stockMatchesNow &&
                                            !!livePriceInfo &&
                                            !livePriceInfo.isProductDiscount &&
                                            (livePriceInfo.prePromoPriceWithPPN ?? normalShop) < normalShop;
                                        const isLiveOnHomepage =
                                            status === "ACTIVE" &&
                                            !!product &&
                                            !isHiddenProduct &&
                                            !isHiddenPrice &&
                                            stockMatchesNow &&
                                            !!livePriceInfo?.hasDiscount;

                                        return (
                                            <tr key={rule.id} className="hover:bg-slate-50/70 transition-colors">
                                                {/* Product & SKU */}
                                                <th scope="row" className="px-4 py-3.5 font-normal align-top">
                                                    <div className="flex items-start gap-3 max-w-xs">
                                                        <div className="w-11 h-11 rounded-xl bg-slate-50 border border-slate-200/80 relative overflow-hidden shrink-0">
                                                            {product?.image ? (
                                                                <Image
                                                                    src={product.image}
                                                                    alt={product.name}
                                                                    fill
                                                                    className="object-contain p-1"
                                                                    sizes="44px"
                                                                />
                                                            ) : (
                                                                <div className="w-full h-full flex items-center justify-center text-[9px] text-slate-400">
                                                                    No Img
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                <span className="font-mono text-xs font-extrabold text-slate-900">
                                                                    {rule.sku}
                                                                </span>
                                                                {rule.badgeLabel && (
                                                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-50 text-red-600 border border-red-200/80">
                                                                        <Tag className="w-2.5 h-2.5" />
                                                                        {rule.badgeLabel}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="text-xs text-slate-600 line-clamp-2 mt-0.5 leading-snug" title={product?.name}>
                                                                {product ? product.name : "Produk tidak ditemukan di DB"}
                                                            </p>
                                                            {product && (
                                                                <p className="text-[10px] text-slate-400 mt-0.5">
                                                                    {product.brand || "-"} · {product.category || "-"}
                                                                </p>
                                                            )}
                                                        </div>
                                                    </div>
                                                </th>

                                                {/* Stock & Condition */}
                                                <td className="px-4 py-3.5 align-top">
                                                    <div className="flex flex-col gap-1.5">
                                                        <span className={`inline-flex items-center gap-1 w-fit text-[11px] font-bold px-2 py-0.5 rounded-lg border ${condMeta.className}`}>
                                                            <CondIcon className="w-3 h-3" />
                                                            {condMeta.label}
                                                        </span>
                                                        <span className={`text-[11px] font-semibold ${stockVal > 0 ? "text-emerald-700" : "text-amber-700"}`}>
                                                            {stockVal > 0 ? `Stok Ready: ${stockVal} unit` : "Stok saat ini: 0 (Indent)"}
                                                        </span>
                                                        {readyWarning && (
                                                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded w-fit">
                                                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                                                Menunggu stok masuk
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Discount Scheme */}
                                                <td className="px-4 py-3.5 align-top">
                                                    <div className="flex flex-col gap-1">
                                                        <span className="text-sm font-black text-red-600 tabular-nums">
                                                            {rule.discountType === "PERCENTAGE"
                                                                ? `-${rule.discountFormula || rule.discountValue}%`
                                                                : rule.discountType === "FIXED_AMOUNT"
                                                                ? `-Rp ${formatRp(rule.discountValue)}`
                                                                : `Rp ${formatRp(rule.discountValue)}`}
                                                        </span>
                                                        <span className="text-[11px] font-medium text-slate-600">
                                                            {rule.discountType === "PERCENTAGE"
                                                                ? rule.discountFormula?.includes("+")
                                                                    ? `Persentase Bertingkat (Efektif ${rule.discountValue}%)`
                                                                    : "Diskon Persentase"
                                                                : rule.discountType === "FIXED_AMOUNT"
                                                                ? `Potongan Nominal (${rule.priceIncludesPPN ? "Incl. PPN" : "DPP"})`
                                                                : `Harga Promo (${rule.priceIncludesPPN ? "Incl. PPN" : "DPP"})`}
                                                        </span>
                                                        <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded w-fit">
                                                            Mode: {applyMeta.label}
                                                        </span>
                                                    </div>
                                                </td>

                                                {/* Price Simulation */}
                                                <td className="px-4 py-3.5 align-top">
                                                    {calc && normalDpp > 0 ? (
                                                        <div className="flex flex-col gap-0.5 tabular-nums">
                                                            {displayNormalShop > effectiveShopPrice && (
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className="text-xs text-slate-400 line-through">
                                                                        Rp {formatRp(displayNormalShop)}
                                                                    </span>
                                                                    {savingsPct > 0 && (
                                                                        <span className="text-[10px] font-extrabold bg-rose-100 text-rose-700 px-1.5 py-0.2 rounded">
                                                                            -{savingsPct}%
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            )}
                                                            <span className="text-sm font-black text-slate-900">
                                                                Rp {formatRp(effectiveShopPrice)}
                                                            </span>
                                                            <span className="text-[10px] text-slate-400">
                                                                DPP: Rp {formatRp(normalDpp)} → Rp {formatRp(effectiveDppPrice)}
                                                            </span>
                                                            {isDefaultCheaper && livePriceInfo && (
                                                                <span
                                                                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded w-fit mt-0.5"
                                                                    title={`Diskon default kategori (${livePriceInfo.ruleName}) menghasilkan Rp ${formatRp(livePriceInfo.prePromoPriceWithPPN || effectiveShopPrice)}, lebih rendah dari nilai promo (Rp ${formatRp(calc.discountedWithPPN)}). Gunakan mode Tambahan (Stack) atau harga promo lebih kecil jika ingin potongan ekstra.`}
                                                                >
                                                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                                                    Default {livePriceInfo.ruleName} lebih murah
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-xs text-slate-400 italic">Harga tidak tersedia</span>
                                                    )}
                                                </td>

                                                {/* Period & Status */}
                                                <td className="px-4 py-3.5 align-top">
                                                    <div className="flex flex-col gap-1.5">
                                                        <span className={`inline-flex items-center gap-1 w-fit text-[11px] font-bold px-2 py-0.5 rounded-lg border ${statusMeta.className}`}>
                                                            <StatusIcon className="w-3 h-3" />
                                                            {statusMeta.label}
                                                        </span>
                                                        {status === "ACTIVE" && (
                                                            isLiveOnHomepage ? (
                                                                <span className="inline-flex items-center gap-1 w-fit text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                    ✓ Tayang di Beranda &amp; Shop
                                                                </span>
                                                            ) : isHiddenProduct ? (
                                                                <span className="inline-flex items-center gap-1 w-fit text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                                                                    Tidak tayang: Produk disembunyikan
                                                                </span>
                                                            ) : isHiddenPrice ? (
                                                                <span className="inline-flex items-center gap-1 w-fit text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                                                                    Tidak tayang: Harga disembunyikan
                                                                </span>
                                                            ) : readyWarning ? (
                                                                <span className="inline-flex items-center gap-1 w-fit text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                                                                    Tidak tayang: Stok 0 (Ready Saja)
                                                                </span>
                                                            ) : indentOnlyWarning ? (
                                                                <span className="inline-flex items-center gap-1 w-fit text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                                                                    Tidak tayang: Stok Ready (Indent Saja)
                                                                </span>
                                                            ) : null
                                                        )}
                                                        <span className="text-[11px] text-slate-500 tabular-nums">
                                                            {rule.startDate || rule.endDate
                                                                ? `${rule.startDate || "Sekarang"} s/d ${rule.endDate || "Seterusnya"}`
                                                                : "Berlaku terus"}
                                                        </span>
                                                        {rule.note && (
                                                            <span className="text-[10px] text-slate-400 line-clamp-1 max-w-[180px]" title={rule.note}>
                                                                Catatan: {rule.note}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Actions */}
                                                <td className="px-4 py-3.5 align-top text-right">
                                                    <div className="inline-flex items-center justify-end gap-1.5">
                                                        <button
                                                            type="button"
                                                            role="switch"
                                                            aria-checked={rule.isActive}
                                                            aria-label={rule.isActive ? `Nonaktifkan diskon ${rule.sku}` : `Aktifkan diskon ${rule.sku}`}
                                                            onClick={() => handleToggleActive(item)}
                                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 ${
                                                                rule.isActive ? "bg-emerald-500" : "bg-slate-300"
                                                            }`}
                                                            title={rule.isActive ? "Klik untuk nonaktifkan" : "Klik untuk aktifkan"}
                                                        >
                                                            <span
                                                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                                                                    rule.isActive ? "translate-x-6" : "translate-x-1"
                                                                }`}
                                                            />
                                                        </button>

                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => openEditModal(item)}
                                                            className="h-8 w-8 p-0 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
                                                            title="Edit Diskon"
                                                            aria-label={`Edit diskon ${rule.sku}`}
                                                        >
                                                            <Pencil className="w-3.5 h-3.5" />
                                                        </Button>

                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => openDeleteDialog(item)}
                                                            className="h-8 w-8 p-0 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                                                            title="Hapus Diskon"
                                                            aria-label={`Hapus diskon ${rule.sku}`}
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </Button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {/* Mobile Responsive Stacked Cards */}
                        <div className="md:hidden divide-y divide-slate-100">
                            {filteredItems.map((item) => {
                                const { rule, product } = item;
                                const status = getProductDiscountStatus(rule, todayJakarta);
                                const statusMeta = getStatusBadge(status);
                                const StatusIcon = statusMeta.icon;
                                const condMeta = getStockConditionMeta(rule.stockCondition);
                                const CondIcon = condMeta.icon;
                                const normalDpp = product?.price || 0;
                                const normalShop = toShopPrice(normalDpp);
                                const stockVal = product?.availableToSell ?? 0;
                                const livePriceInfo = product && normalDpp > 0
                                    ? calculatePriceInfo(
                                          normalDpp,
                                          product.category || null,
                                          null,
                                          categoryMappings,
                                          stockVal,
                                          discountRules,
                                          product.brand || null,
                                          hidePriceRules,
                                          true,
                                          product.sku,
                                          product.name,
                                          null,
                                          [rule]
                                      )
                                    : null;
                                const calc = normalDpp > 0 ? applyProductDiscountToPrice(normalDpp, rule, 1.11) : null;
                                const displayNormalShop = livePriceInfo ? livePriceInfo.originalPriceWithPPN : normalShop;
                                const effectiveShopPrice = livePriceInfo ? livePriceInfo.discountedPriceWithPPN : (calc?.discountedWithPPN || normalShop);
                                const mobileSavingsPct = livePriceInfo ? (livePriceInfo.savingsPercent || 0) : 0;

                                return (
                                    <div key={rule.id} className="p-4 space-y-3">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="font-mono text-xs font-extrabold text-slate-900">{rule.sku}</span>
                                                    <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg border ${statusMeta.className}`}>
                                                        <StatusIcon className="w-3 h-3" />
                                                        {statusMeta.label}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-slate-600 line-clamp-2 mt-0.5">{product?.name || rule.sku}</p>
                                            </div>
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-checked={rule.isActive}
                                                aria-label={`Toggle status ${rule.sku}`}
                                                onClick={() => handleToggleActive(item)}
                                                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                                                    rule.isActive ? "bg-emerald-500" : "bg-slate-300"
                                                }`}
                                            >
                                                <span
                                                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                                        rule.isActive ? "translate-x-6" : "translate-x-1"
                                                    }`}
                                                />
                                            </button>
                                        </div>

                                        <div className="flex items-center justify-between bg-slate-50 rounded-xl p-2.5 text-xs">
                                            <div>
                                                <span className="text-[10px] text-slate-500 block">Diskon</span>
                                                <span className="font-black text-red-600">
                                                    {rule.discountType === "PERCENTAGE"
                                                        ? `-${rule.discountFormula || rule.discountValue}%`
                                                        : rule.discountType === "FIXED_AMOUNT"
                                                        ? `-Rp ${formatRp(rule.discountValue)}`
                                                        : `Rp ${formatRp(rule.discountValue)}`}
                                                </span>
                                            </div>
                                            {calc && normalDpp > 0 && (
                                                <div className="text-right tabular-nums">
                                                    {displayNormalShop > effectiveShopPrice && (
                                                        <div className="flex items-center justify-end gap-1">
                                                            <span className="text-[10px] text-slate-400 line-through">
                                                                Rp {formatRp(displayNormalShop)}
                                                            </span>
                                                            {mobileSavingsPct > 0 && (
                                                                <span className="text-[9px] font-extrabold bg-rose-100 text-rose-700 px-1 rounded">
                                                                    -{mobileSavingsPct}%
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                    <span className="font-black text-slate-900">
                                                        Rp {formatRp(effectiveShopPrice)}
                                                    </span>
                                                </div>
                                            )}
                                        </div>

                                        <div className="flex items-center justify-between gap-2 pt-1">
                                            <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg border ${condMeta.className}`}>
                                                <CondIcon className="w-3 h-3" />
                                                {condMeta.label}
                                            </span>
                                            <div className="flex items-center gap-1">
                                                <Button type="button" variant="outline" size="sm" onClick={() => openEditModal(item)} className="h-8 text-xs rounded-lg">
                                                    Edit
                                                </Button>
                                                <Button type="button" variant="outline" size="sm" onClick={() => openDeleteDialog(item)} className="h-8 text-xs rounded-lg text-red-600 border-red-200 hover:bg-red-50">
                                                    Hapus
                                                </Button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>

            {/* ════════════════════════════════════════════════════════════════ */}
            {/* NATIVE MODAL <dialog>: CREATE / EDIT PRODUCT DISCOUNT           */}
            {/* ════════════════════════════════════════════════════════════════ */}
            <dialog
                ref={formDialogRef}
                aria-labelledby={formDialogTitleId}
                className="admin-modal-dialog m-auto w-[min(95vw,720px)] max-h-[90vh] rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl overflow-hidden"
            >
                <form onSubmit={handleSubmit} noValidate className="flex flex-col max-h-[90vh]">
                    {/* Modal Header */}
                    <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70 shrink-0">
                        <div className="flex items-center gap-2.5">
                            <span className="p-2 rounded-xl bg-red-50 text-red-600 border border-red-100">
                                <Sparkles className="w-4 h-4" />
                            </span>
                            <div>
                                <h1 id={formDialogTitleId} className="text-base font-black text-slate-900">
                                    {editingRule ? `Edit Diskon SKU: ${editingRule.sku}` : "Tambah Diskon Produk (SKU)"}
                                </h1>
                                <p className="text-xs text-slate-500">
                                    Pilih SKU, jenis diskon, dan kondisi stok yang diinginkan.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={closeFormDialog}
                            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
                            aria-label="Tutup modal"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Modal Scrollable Body */}
                    <div className="p-6 overflow-y-auto space-y-5 flex-1">
                        {formError && (
                            <div role="alert" className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                <span>{formError}</span>
                            </div>
                        )}

                        {/* 1. SKU Picker */}
                        <div ref={skuSearchWrapperRef} className="space-y-2 relative">
                            <label htmlFor="sku-picker-input" className="block text-xs font-bold text-slate-800">
                                Pilih SKU Produk <span className="text-red-500" aria-hidden="true">*</span>
                                {!editingRule && (
                                    <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                                        (Bisa pilih 1 atau beberapa SKU sekaligus)
                                    </span>
                                )}
                            </label>

                            <div className="relative">
                                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    id="sku-picker-input"
                                    type="search"
                                    autoFocus
                                    autoCorrect="off"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    value={skuQuery}
                                    onFocus={() => {
                                        if (skuResults.length > 0) setShowSkuDropdown(true);
                                    }}
                                    onChange={(e) => setSkuQuery(e.target.value)}
                                    onBlur={() => setTouchedFields((prev) => ({ ...prev, sku: true }))}
                                    placeholder="Ketik SKU atau nama produk (min. 2 karakter), misal: 5SY7110 atau 3RT2025..."
                                    aria-invalid={showFieldError("sku") ? "true" : "false"}
                                    aria-describedby={showFieldError("sku") ? "sku-picker-error" : undefined}
                                    className="w-full h-11 pl-9 pr-9 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
                                />
                                {isSearchingSku && (
                                    <Loader2 className="w-4 h-4 text-red-500 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                                )}
                            </div>

                            {showFieldError("sku") && (
                                <p id="sku-picker-error" className="text-xs text-rose-600 font-medium flex items-center gap-1">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    {fieldErrors.sku}
                                </p>
                            )}

                            {/* Autocomplete Dropdown */}
                            {showSkuDropdown && skuQuery.trim().length >= 2 && (
                                <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-slate-200 rounded-xl shadow-xl max-h-64 overflow-y-auto divide-y divide-slate-100">
                                    {isSearchingSku ? (
                                        <div className="p-4 text-center text-xs text-slate-500">Mencari produk...</div>
                                    ) : skuResults.length === 0 ? (
                                        <div className="p-4 text-center text-xs text-slate-500">
                                            Produk dengan kata kunci &quot;{skuQuery}&quot; tidak ditemukan.
                                        </div>
                                    ) : (
                                        skuResults.map((prod) => {
                                            const alreadyPicked = selectedProducts.some(
                                                (p) => p.sku.toUpperCase() === prod.sku.toUpperCase()
                                            );
                                            return (
                                                <button
                                                    key={prod.id}
                                                    type="button"
                                                    onClick={() => handleSelectProduct(prod)}
                                                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-left transition-colors ${
                                                        alreadyPicked ? "bg-emerald-50/70" : "hover:bg-slate-50"
                                                    }`}
                                                >
                                                    <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-100 relative overflow-hidden shrink-0">
                                                        {prod.image ? (
                                                            <Image src={prod.image} alt={prod.name} fill className="object-contain p-0.5" sizes="36px" />
                                                        ) : (
                                                            <div className="w-full h-full flex items-center justify-center text-[9px] text-slate-400">
                                                                No Img
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="font-mono text-xs font-extrabold text-slate-900">{prod.sku}</span>
                                                            <span
                                                                className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                                                                    prod.availableToSell > 0
                                                                        ? "bg-emerald-100 text-emerald-700"
                                                                        : "bg-amber-100 text-amber-700"
                                                                }`}
                                                            >
                                                                {prod.availableToSell > 0 ? `Ready: ${prod.availableToSell}` : "Indent"}
                                                            </span>
                                                        </div>
                                                        <p className="text-xs text-slate-600 truncate">{prod.name}</p>
                                                    </div>
                                                    <div className="text-right shrink-0 tabular-nums">
                                                        <p className="text-xs font-extrabold text-red-600">
                                                            Rp {formatRp(toShopPrice(prod.price))}
                                                        </p>
                                                        <p className="text-[10px] text-slate-400">
                                                            DPP: Rp {formatRp(prod.price)}
                                                        </p>
                                                    </div>
                                                </button>
                                            );
                                        })
                                    )}
                                </div>
                            )}

                            {/* Selected SKU Chips */}
                            {selectedProducts.length > 0 && (
                                <div className="flex flex-wrap gap-2 pt-1">
                                    {selectedProducts.map((prod) => (
                                        <div
                                            key={prod.sku}
                                            className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs"
                                        >
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="font-mono font-extrabold text-slate-900">{prod.sku}</span>
                                                    <span
                                                        className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                                                            prod.availableToSell > 0
                                                                ? "bg-emerald-100 text-emerald-700"
                                                                : "bg-amber-100 text-amber-700"
                                                        }`}
                                                    >
                                                        {prod.availableToSell > 0 ? `Ready: ${prod.availableToSell}` : "Indent"}
                                                    </span>
                                                </div>
                                                <p className="text-[11px] text-slate-500 truncate max-w-[240px]">
                                                    {prod.name}
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveSelectedProduct(prod.sku)}
                                                className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                                                aria-label={`Hapus SKU ${prod.sku} dari pilihan`}
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* 2. Discount Type (Radio Group inside <fieldset><legend>) */}
                        <fieldset className="space-y-2">
                            <legend className="text-xs font-bold text-slate-800">
                                Jenis Diskon <span className="text-red-500" aria-hidden="true">*</span>
                            </legend>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                {[
                                    {
                                        value: "PERCENTAGE" as ProductDiscountType,
                                        title: "Persentase (%)",
                                        desc: "Misal: 15% atau bertingkat 10+5%",
                                    },
                                    {
                                        value: "FIXED_AMOUNT" as ProductDiscountType,
                                        title: "Potongan Harga (Rp)",
                                        desc: "Potong nominal, misal -Rp 50.000",
                                    },
                                    {
                                        value: "FIXED_PRICE" as ProductDiscountType,
                                        title: "Harga Promo (Rp)",
                                        desc: "Set harga net, misal Rp 350.000",
                                    },
                                ].map((opt) => {
                                    const checked = discountType === opt.value;
                                    return (
                                        <label
                                            key={opt.value}
                                            className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                                                checked
                                                    ? "border-red-500 bg-red-50/50 ring-2 ring-red-500/15"
                                                    : "border-slate-200 bg-white hover:border-slate-300"
                                            }`}
                                        >
                                            <input
                                                type="radio"
                                                name="discountType"
                                                value={opt.value}
                                                checked={checked}
                                                onChange={() => {
                                                    setDiscountType(opt.value);
                                                    setFormError(null);
                                                }}
                                                className="mt-0.5 accent-red-600"
                                            />
                                            <span className="block">
                                                <span className="block text-xs font-bold text-slate-900">{opt.title}</span>
                                                <span className="block text-[11px] text-slate-500 mt-0.5 leading-snug">{opt.desc}</span>
                                            </span>
                                        </label>
                                    );
                                })}
                            </div>
                        </fieldset>

                        {/* 3. Discount Value Input (+ Basis PPN if nominal) */}
                        <div className="space-y-3 bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4">
                            {discountType === "PERCENTAGE" ? (
                                <div className="space-y-1.5">
                                    <label htmlFor="discount-percentage-input" className="block text-xs font-bold text-slate-800">
                                        Nilai Diskon Persentase (%) <span className="text-red-500" aria-hidden="true">*</span>
                                    </label>
                                    <p id="discount-percentage-hint" className="text-[11px] text-slate-500">
                                        Ketik angka tunggal (contoh: <code className="font-mono font-bold">15</code>) atau bertingkat dengan tanda + (contoh: <code className="font-mono font-bold">10+5</code>).
                                    </p>
                                    <div className="relative max-w-xs">
                                        <input
                                            id="discount-percentage-input"
                                            type="text"
                                            inputMode="decimal"
                                            autoCorrect="off"
                                            autoCapitalize="none"
                                            spellCheck={false}
                                            value={percentageInput}
                                            onChange={(e) => {
                                                setPercentageInput(e.target.value);
                                                setFormError(null);
                                            }}
                                            onBlur={() => setTouchedFields((prev) => ({ ...prev, discountValue: true }))}
                                            placeholder="Contoh: 15 atau 10+5"
                                            aria-invalid={showFieldError("discountValue") ? "true" : "false"}
                                            aria-describedby={
                                                showFieldError("discountValue")
                                                    ? "discount-percentage-hint discount-value-error"
                                                    : "discount-percentage-hint"
                                            }
                                            className="w-full h-11 pl-3.5 pr-10 rounded-xl border border-slate-300 bg-white text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
                                        />
                                        <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                                            %
                                        </span>
                                    </div>
                                    {percentageInput.includes("+") && parseStringDiscount(percentageInput).length > 1 && (
                                        <p className="text-[11px] font-semibold text-emerald-700">
                                            Total diskon efektif: {computeCombinedDiscountPercent(percentageInput)}%
                                        </p>
                                    )}
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    <div className="space-y-1.5">
                                        <label htmlFor="discount-nominal-input" className="block text-xs font-bold text-slate-800">
                                            {discountType === "FIXED_AMOUNT" ? "Nominal Potongan Harga (Rp)" : "Harga Promo Spesial (Rp)"}{" "}
                                            <span className="text-red-500" aria-hidden="true">*</span>
                                        </label>
                                        <div className="relative max-w-xs">
                                            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                                                Rp
                                            </span>
                                            <input
                                                id="discount-nominal-input"
                                                type="text"
                                                inputMode="numeric"
                                                value={nominalInput}
                                                onChange={(e) => {
                                                    const digits = e.target.value.replace(/[^0-9]/g, "");
                                                    setNominalInput(digits);
                                                    setFormError(null);
                                                }}
                                                onBlur={() => setTouchedFields((prev) => ({ ...prev, discountValue: true }))}
                                                placeholder={discountType === "FIXED_AMOUNT" ? "Contoh: 50000" : "Contoh: 350000"}
                                                aria-invalid={showFieldError("discountValue") ? "true" : "false"}
                                                aria-describedby={showFieldError("discountValue") ? "discount-value-error" : undefined}
                                                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
                                            />
                                        </div>
                                        {nominalInput && Number(nominalInput) > 0 && (
                                            <p className="text-[11px] text-slate-500 font-medium tabular-nums">
                                                Terbaca: <strong>Rp {formatRp(Number(nominalInput))}</strong>
                                            </p>
                                        )}
                                    </div>

                                    {/* Basis PPN Radio */}
                                    <fieldset className="space-y-1.5 pt-1">
                                        <legend className="text-xs font-bold text-slate-700">
                                            Basis Perhitungan Nominal
                                        </legend>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            <label
                                                className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer text-xs ${
                                                    !priceIncludesPPN
                                                        ? "border-red-500 bg-white ring-1 ring-red-500/20"
                                                        : "border-slate-200 bg-white/70"
                                                }`}
                                            >
                                                <input
                                                    type="radio"
                                                    name="priceIncludesPPN"
                                                    checked={!priceIncludesPPN}
                                                    onChange={() => setPriceIncludesPPN(false)}
                                                    className="mt-0.5 accent-red-600"
                                                />
                                                <span>
                                                    <strong className="block text-slate-900">Harga Dasar / DPP (Sebelum PPN)</strong>
                                                    <span className="text-[11px] text-slate-500">Otomatis +PPN 11% saat tayang di shop</span>
                                                </span>
                                            </label>
                                            <label
                                                className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer text-xs ${
                                                    priceIncludesPPN
                                                        ? "border-red-500 bg-white ring-1 ring-red-500/20"
                                                        : "border-slate-200 bg-white/70"
                                                }`}
                                            >
                                                <input
                                                    type="radio"
                                                    name="priceIncludesPPN"
                                                    checked={priceIncludesPPN}
                                                    onChange={() => setPriceIncludesPPN(true)}
                                                    className="mt-0.5 accent-red-600"
                                                />
                                                <span>
                                                    <strong className="block text-slate-900">Harga Tayang Shop (Sudah Incl. PPN)</strong>
                                                    <span className="text-[11px] text-slate-500">Nominal langsung tampil persis di shop</span>
                                                </span>
                                            </label>
                                        </div>
                                    </fieldset>
                                </div>
                            )}

                            {showFieldError("discountValue") && (
                                <p id="discount-value-error" className="text-xs text-rose-600 font-medium flex items-center gap-1">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    {fieldErrors.discountValue}
                                </p>
                            )}
                        </div>

                        {/* 4. Stock Condition (Radio Group inside <fieldset><legend>) */}
                        <fieldset className="space-y-2">
                            <legend className="text-xs font-bold text-slate-800">
                                Kondisi Stok Barang yang Mendapat Diskon <span className="text-red-500" aria-hidden="true">*</span>
                            </legend>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                {[
                                    {
                                        value: "READY_ONLY" as ProductDiscountStockCondition,
                                        title: "Ready Stock Saja",
                                        desc: "Hanya diskon jika stok > 0. Qty indent tetap harga normal.",
                                        badge: "Stok Tersedia",
                                    },
                                    {
                                        value: "ALL" as ProductDiscountStockCondition,
                                        title: "Ready Stock & Indent",
                                        desc: "Diskon berlaku baik barang ready stock maupun indent.",
                                        badge: "Semua Stok",
                                    },
                                    {
                                        value: "INDENT_ONLY" as ProductDiscountStockCondition,
                                        title: "Indent Saja",
                                        desc: "Diskon khusus untuk pemesanan indent (stok 0).",
                                        badge: "Pre-Order",
                                    },
                                ].map((opt) => {
                                    const checked = stockCondition === opt.value;
                                    return (
                                        <label
                                            key={opt.value}
                                            className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                                                checked
                                                    ? "border-emerald-600 bg-emerald-50/50 ring-2 ring-emerald-500/15"
                                                    : "border-slate-200 bg-white hover:border-slate-300"
                                            }`}
                                        >
                                            <input
                                                type="radio"
                                                name="stockCondition"
                                                value={opt.value}
                                                checked={checked}
                                                onChange={() => setStockCondition(opt.value)}
                                                className="mt-0.5 accent-emerald-600"
                                            />
                                            <span className="block">
                                                <span className="block text-xs font-bold text-slate-900">{opt.title}</span>
                                                <span className="block text-[11px] text-slate-500 mt-0.5 leading-snug">{opt.desc}</span>
                                            </span>
                                        </label>
                                    );
                                })}
                            </div>
                        </fieldset>

                        {/* 5. Interaction Mode with Customer / Default Discounts */}
                        <fieldset className="space-y-2">
                            <legend className="text-xs font-bold text-slate-800">
                                Interaksi dengan Diskon Customer / Diskon Default
                            </legend>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {[
                                    {
                                        value: "STACK" as ProductDiscountApplyMode,
                                        title: "Gabung + Diskon Default / Customer",
                                        desc: "Rekomendasi: potongan/harga promo tetap terkena diskon default (LP 30+30%, CP 30+20%) atau diskon VIP customer.",
                                    },
                                    {
                                        value: "OVERRIDE" as ProductDiscountApplyMode,
                                        title: "Harga Nett Final (Tanpa Diskon Lain)",
                                        desc: "Harga promo langsung menjadi harga akhir (tidak dikurangi diskon default atau diskon customer lagi).",
                                    },
                                ].map((opt) => {
                                    const checked =
                                        opt.value === "STACK"
                                            ? applyMode === "STACK" || applyMode === "BEST_PRICE"
                                            : applyMode === "OVERRIDE";
                                    return (
                                        <label
                                            key={opt.value}
                                            className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                                                checked
                                                    ? "border-slate-900 bg-slate-50 ring-2 ring-slate-900/10"
                                                    : "border-slate-200 bg-white hover:border-slate-300"
                                            }`}
                                        >
                                            <input
                                                type="radio"
                                                name="applyMode"
                                                value={opt.value}
                                                checked={checked}
                                                onChange={() => setApplyMode(opt.value)}
                                                className="mt-0.5 accent-slate-900"
                                            />
                                            <span className="block">
                                                <span className="block text-xs font-bold text-slate-900">{opt.title}</span>
                                                <span className="block text-[11px] text-slate-500 mt-0.5 leading-snug">{opt.desc}</span>
                                            </span>
                                        </label>
                                    );
                                })}
                            </div>
                        </fieldset>

                        {/* 6. Live Price Preview Box */}
                        {previewCalculation && (
                            <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/70 via-white to-slate-50 p-4 space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                                        Simulasi Harga Live ({previewCalculation.sample.sku})
                                    </span>
                                    {selectedProducts.length > 1 && (
                                        <span className="text-[10px] font-semibold text-slate-500">
                                            Menampilkan sampel SKU pertama dari {selectedProducts.length} SKU
                                        </span>
                                    )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs tabular-nums">
                                    {/* Ready Stock Preview */}
                                    <div className="bg-white rounded-xl border border-slate-200/80 p-3 space-y-1">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
                                            Saat Kondisi Ready Stock
                                        </span>
                                        {previewCalculation.readyHasValidDiscount ? (
                                            <>
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="text-slate-400 line-through">
                                                        Rp {formatRp(previewCalculation.readyNormalShop)}
                                                    </span>
                                                    <ArrowRight className="w-3 h-3 text-slate-400" />
                                                    <span className="text-sm font-black text-red-600">
                                                        Rp {formatRp(previewCalculation.promoShop)}
                                                    </span>
                                                    {previewCalculation.savingsPct > 0 && (
                                                        <span className="text-[10px] font-extrabold bg-rose-100 text-rose-700 px-1.5 py-0.2 rounded">
                                                            -{previewCalculation.savingsPct}%
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] text-slate-400">
                                                    DPP Accurate: Rp {formatRp(previewCalculation.normalDpp)} → Rp {formatRp(previewCalculation.promoDpp)}
                                                </p>
                                            </>
                                        ) : (
                                            <div className="space-y-0.5">
                                                <span className="text-sm font-bold text-slate-700">
                                                    Rp {formatRp(previewCalculation.readyNormalShop)}
                                                </span>
                                                <p className="text-[10px] text-slate-400">
                                                    {previewCalculation.readyApplies ? "Masukkan nilai diskon untuk melihat simulasi" : "Tidak kena promo (Harga Utama)"}
                                                </p>
                                            </div>
                                        )}
                                    </div>

                                    {/* Indent Preview */}
                                    <div className="bg-white rounded-xl border border-slate-200/80 p-3 space-y-1">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-sky-700 block">
                                            Saat Kondisi Indent (Stok 0)
                                        </span>
                                        {previewCalculation.indentHasValidDiscount ? (
                                            <>
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="text-slate-400 line-through">
                                                        Rp {formatRp(previewCalculation.indentNormalShop)}
                                                    </span>
                                                    <ArrowRight className="w-3 h-3 text-slate-400" />
                                                    <span className="text-sm font-black text-red-600">
                                                        Rp {formatRp(previewCalculation.indentPromoShop)}
                                                    </span>
                                                    {previewCalculation.indentSavingsPct > 0 && (
                                                        <span className="text-[10px] font-extrabold bg-rose-100 text-rose-700 px-1.5 py-0.2 rounded">
                                                            -{previewCalculation.indentSavingsPct}%
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] text-slate-400">
                                                    DPP Accurate: Rp {formatRp(previewCalculation.normalDpp)} → Rp {formatRp(previewCalculation.indentPromoDpp)}
                                                </p>
                                            </>
                                        ) : (
                                            <div className="space-y-0.5">
                                                <span className="text-sm font-bold text-slate-700">
                                                    Rp {formatRp(previewCalculation.indentNormalShop)}
                                                </span>
                                                <p className="text-[10px] text-slate-400">
                                                    {previewCalculation.indentApplies ? "Masukkan nilai diskon untuk melihat simulasi" : "Tidak kena promo (Harga Utama)"}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {previewCalculation.defaultBeatsPromo && (
                                    <p className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                        <span>
                                            Perhatian: Produk ini sudah memiliki diskon default kategori (<strong>{previewCalculation.defaultRuleName}</strong> → Rp {formatRp(previewCalculation.defaultReadyShop)}). Karena nilai promo lebih tinggi dari harga default, pilih mode <strong>Tambahan (Stack)</strong> atau masukkan harga promo di bawah Rp {formatRp(previewCalculation.defaultReadyShop)} agar ada potongan ekstra.
                                        </span>
                                    </p>
                                )}

                                {stockCondition === "READY_ONLY" && previewCalculation.sample.availableToSell <= 0 && (
                                    <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                        Catatan: Stok SKU {previewCalculation.sample.sku} saat ini 0 (Indent). Diskon akan otomatis tayang begitu stok tersedia.
                                    </p>
                                )}
                            </div>
                        )}

                        {/* 7. Optional Promo Label, Schedule & Notes */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <label htmlFor="badge-label-input" className="block text-xs font-bold text-slate-800">
                                    Label Badge Promo <span className="text-[11px] font-normal text-slate-400">(Opsional)</span>
                                </label>
                                <input
                                    id="badge-label-input"
                                    type="text"
                                    maxLength={24}
                                    value={badgeLabel}
                                    onChange={(e) => setBadgeLabel(e.target.value)}
                                    placeholder="Contoh: Promo, Flash Sale, Cuci Gudang"
                                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
                                />
                                <div className="flex flex-wrap gap-1.5 pt-0.5">
                                    {QUICK_BADGE_LABELS.map((lbl) => (
                                        <button
                                            key={lbl}
                                            type="button"
                                            onClick={() => setBadgeLabel(lbl)}
                                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-colors ${
                                                badgeLabel === lbl
                                                    ? "bg-red-600 text-white border-red-600"
                                                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                                            }`}
                                        >
                                            {lbl}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="promo-note-input" className="block text-xs font-bold text-slate-800">
                                    Catatan Internal <span className="text-[11px] font-normal text-slate-400">(Opsional)</span>
                                </label>
                                <input
                                    id="promo-note-input"
                                    type="text"
                                    maxLength={150}
                                    value={note}
                                    onChange={(e) => setNote(e.target.value)}
                                    placeholder="Misal: Promo akhir tahun stok gudang"
                                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <label htmlFor="promo-start-date" className="block text-xs font-bold text-slate-800">
                                    Tanggal Mulai <span className="text-[11px] font-normal text-slate-400">(Kosong = langsung aktif)</span>
                                </label>
                                <input
                                    id="promo-start-date"
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => {
                                        setStartDate(e.target.value);
                                        setFormError(null);
                                    }}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <label htmlFor="promo-end-date" className="block text-xs font-bold text-slate-800">
                                    Tanggal Berakhir <span className="text-[11px] font-normal text-slate-400">(Kosong = tanpa batas)</span>
                                </label>
                                <input
                                    id="promo-end-date"
                                    type="date"
                                    value={endDate}
                                    min={startDate || undefined}
                                    onChange={(e) => {
                                        setEndDate(e.target.value);
                                        setFormError(null);
                                    }}
                                    onBlur={() => setTouchedFields((prev) => ({ ...prev, endDate: true }))}
                                    aria-invalid={showFieldError("endDate") ? "true" : "false"}
                                    aria-describedby={showFieldError("endDate") ? "promo-end-date-error" : undefined}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
                                />
                                {showFieldError("endDate") && (
                                    <p id="promo-end-date-error" className="text-xs text-rose-600 font-medium">
                                        {fieldErrors.endDate}
                                    </p>
                                )}
                            </div>
                        </div>

                        {/* Active Checkbox */}
                        <div className="flex items-center gap-2.5 pt-1">
                            <input
                                id="promo-is-active"
                                type="checkbox"
                                checked={isActive}
                                onChange={(e) => setIsActive(e.target.checked)}
                                className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                            />
                            <label htmlFor="promo-is-active" className="text-xs font-bold text-slate-800 cursor-pointer">
                                Aktifkan aturan diskon ini segera setelah disimpan
                            </label>
                        </div>
                    </div>

                    {/* Modal Footer */}
                    <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-100 bg-slate-50/70 shrink-0">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={closeFormDialog}
                            className="h-10 px-4 rounded-xl text-xs font-bold"
                        >
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            disabled={isSaving}
                            className="h-10 px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-2"
                        >
                            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                            {editingRule
                                ? "Simpan Perubahan"
                                : selectedProducts.length > 1
                                ? `Simpan untuk ${selectedProducts.length} SKU`
                                : "Simpan Diskon Produk"}
                        </Button>
                    </div>
                </form>
            </dialog>

            {/* ════════════════════════════════════════════════════════════════ */}
            {/* NATIVE MODAL <dialog>: DELETE CONFIRMATION                      */}
            {/* ════════════════════════════════════════════════════════════════ */}
            <dialog
                ref={deleteDialogRef}
                aria-labelledby={deleteDialogTitleId}
                className="admin-modal-dialog m-auto w-[min(92vw,420px)] rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            >
                <div className="space-y-4">
                    <div className="flex items-start gap-3">
                        <span className="p-2.5 rounded-xl bg-rose-50 text-rose-600 border border-rose-100 shrink-0">
                            <Trash2 className="w-5 h-5" />
                        </span>
                        <div>
                            <h1 id={deleteDialogTitleId} className="text-base font-black text-slate-900">
                                Hapus Diskon Produk?
                            </h1>
                            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                Aturan diskon untuk SKU{" "}
                                <strong className="font-mono text-slate-900">{deleteTarget?.rule.sku}</strong> akan dihapus permanen dan harga produk akan kembali mengikuti harga normal.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2">
                        <Button
                            type="button"
                            variant="outline"
                            autoFocus
                            onClick={closeDeleteDialog}
                            disabled={isDeleting}
                            className="h-9 px-4 rounded-xl text-xs font-bold"
                        >
                            Batal
                        </Button>
                        <Button
                            type="button"
                            onClick={handleConfirmDelete}
                            disabled={isDeleting}
                            className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                        >
                            {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            Ya, Hapus
                        </Button>
                    </div>
                </div>
            </dialog>
        </div>
    );
}
