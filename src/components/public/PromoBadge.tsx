"use client";

import React from "react";
import { Zap, Flame, Sparkles, Tag, Crown } from "lucide-react";
import { cn } from "@/lib/utils";

export type PromoTagVariant = "flash-sale" | "clearance" | "special" | "promo";

export interface PromoTagTheme {
    variant: PromoTagVariant;
    badgeBg: string;
    bannerHeaderBg: string;
    bannerSurfaceBg: string;
    bannerBorder: string;
    accentText: string;
    softPillBg: string;
    Icon: React.ComponentType<{ className?: string }>;
    iconClassName: string;
}

export function getPromoTagTheme(label?: string | null): PromoTagTheme {
    const normalized = (label || "Promo").trim().toLowerCase();

    if (normalized.includes("flash")) {
        return {
            variant: "flash-sale",
            badgeBg: "bg-gradient-to-r from-orange-500 via-red-600 to-rose-600 text-white shadow-sm shadow-red-500/25",
            bannerHeaderBg: "bg-gradient-to-r from-orange-500 via-red-600 to-rose-600 text-white",
            bannerSurfaceBg: "bg-gradient-to-br from-orange-50/80 via-red-50/60 to-white",
            bannerBorder: "border-red-200/80",
            accentText: "text-red-600",
            softPillBg: "bg-red-100 text-red-700 border-red-200",
            Icon: Zap,
            iconClassName: "fill-yellow-300 text-yellow-200",
        };
    }

    if (normalized.includes("cuci") || normalized.includes("clearance")) {
        return {
            variant: "clearance",
            badgeBg: "bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-sm shadow-amber-500/25",
            bannerHeaderBg: "bg-gradient-to-r from-amber-500 to-orange-600 text-white",
            bannerSurfaceBg: "bg-gradient-to-br from-amber-50/80 via-orange-50/50 to-white",
            bannerBorder: "border-amber-200/80",
            accentText: "text-orange-600",
            softPillBg: "bg-amber-100 text-amber-800 border-amber-200",
            Icon: Flame,
            iconClassName: "fill-amber-200 text-amber-100",
        };
    }

    if (normalized.includes("special") || normalized.includes("spesial")) {
        return {
            variant: "special",
            badgeBg: "bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow-sm shadow-rose-500/25",
            bannerHeaderBg: "bg-gradient-to-r from-rose-600 to-pink-600 text-white",
            bannerSurfaceBg: "bg-gradient-to-br from-rose-50/80 via-pink-50/40 to-white",
            bannerBorder: "border-rose-200/80",
            accentText: "text-rose-600",
            softPillBg: "bg-rose-100 text-rose-700 border-rose-200",
            Icon: Sparkles,
            iconClassName: "text-rose-100",
        };
    }

    return {
        variant: "promo",
        badgeBg: "bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-sm shadow-red-500/25",
        bannerHeaderBg: "bg-gradient-to-r from-red-600 to-rose-600 text-white",
        bannerSurfaceBg: "bg-gradient-to-br from-red-50/80 via-rose-50/40 to-white",
        bannerBorder: "border-red-200/80",
        accentText: "text-red-600",
        softPillBg: "bg-red-100 text-red-700 border-red-200",
        Icon: Tag,
        iconClassName: "text-red-100",
    };
}

export function formatPromoDateId(dateStr?: string | null): string | null {
    if (!dateStr) return null;
    const parts = dateStr.trim().split("-");
    if (parts.length !== 3) return dateStr;
    const year = Number(parts[0]);
    const month = Number(parts[1]) - 1;
    const day = Number(parts[2]);
    if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) return dateStr;
    const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    return `${day} ${months[month] || ""} ${year}`.trim();
}

interface PromoBadgeProps {
    label?: string | null;
    savingsPercent?: number | null;
    size?: "xs" | "sm" | "md";
    showPercent?: boolean;
    className?: string;
}

export default function PromoBadge({
    label,
    savingsPercent,
    size = "sm",
    showPercent = true,
    className,
}: PromoBadgeProps) {
    const displayLabel = (label || "Promo").trim() || "Promo";
    const theme = getPromoTagTheme(displayLabel);
    const Icon = theme.Icon;
    const pct = savingsPercent && savingsPercent > 0 ? Math.round(savingsPercent) : 0;

    const sizeStyles = {
        xs: "px-1.5 py-0.5 text-[9px] gap-1 rounded-md",
        sm: "px-2 py-0.5 text-[10px] gap-1 rounded-lg",
        md: "px-2.5 py-1 text-[11px] gap-1.5 rounded-lg",
    }[size];

    const iconSizes = {
        xs: "w-2.5 h-2.5",
        sm: "w-3 h-3",
        md: "w-3.5 h-3.5",
    }[size];

    return (
        <span
            className={cn(
                "inline-flex items-center font-extrabold uppercase tracking-wide leading-none select-none whitespace-nowrap",
                theme.badgeBg,
                sizeStyles,
                className
            )}
        >
            <Icon className={cn(iconSizes, "shrink-0", theme.iconClassName)} />
            <span>{displayLabel}</span>
            {showPercent && pct > 0 && (
                <span className="bg-black/20 px-1 py-0.5 rounded text-[0.9em] font-black">
                    -{pct}%
                </span>
            )}
        </span>
    );
}

interface VipBadgeProps {
    label?: string;
    savingsPercent?: number | null;
    size?: "xs" | "sm" | "md";
    showPercent?: boolean;
    className?: string;
}

export function VipBadge({
    label = "Diskon VIP",
    savingsPercent,
    size = "sm",
    showPercent = true,
    className,
}: VipBadgeProps) {
    const pct = savingsPercent && savingsPercent > 0 ? Math.round(savingsPercent) : 0;

    const sizeStyles = {
        xs: "px-1.5 py-0.5 text-[9px] gap-1 rounded-md",
        sm: "px-2 py-0.5 text-[10px] gap-1 rounded-lg",
        md: "px-2.5 py-1 text-[11px] gap-1.5 rounded-lg",
    }[size];

    const iconSizes = {
        xs: "w-2.5 h-2.5",
        sm: "w-3 h-3",
        md: "w-3.5 h-3.5",
    }[size];

    return (
        <span
            className={cn(
                "inline-flex items-center font-extrabold uppercase tracking-wide leading-none select-none whitespace-nowrap bg-gradient-to-r from-amber-500 via-yellow-500 to-amber-600 text-slate-950 shadow-sm shadow-amber-500/25",
                sizeStyles,
                className
            )}
        >
            <Crown className={cn(iconSizes, "shrink-0 text-amber-950")} />
            <span>{label}</span>
            {showPercent && pct > 0 && (
                <span className="bg-slate-950/15 px-1 py-0.5 rounded text-[0.9em] font-black">
                    -{pct}%
                </span>
            )}
        </span>
    );
}
