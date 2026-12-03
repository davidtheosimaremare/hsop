import dynamic from "next/dynamic";
import SiteHeader from "@/components/layout/SiteHeader";
import HeroSlider from "@/components/home/HeroSlider";
import CategorySection from "@/components/home/CategorySection";
import Footer from "@/components/layout/Footer";
import { Suspense } from "react";
import type { Metadata } from "next";

// Lazy load components that are below the fold
const ClientPortfolioSection = dynamic(() => import("@/components/home/ClientPortfolioSection"), {
  loading: () => <div className="h-96 animate-pulse bg-gray-100" />
});
const PromoBanners = dynamic(() => import("@/components/home/PromoBanners"), {
  loading: () => <div className="h-48 animate-pulse bg-gray-100" />
});
const NewsSection = dynamic(() => import("@/components/home/NewsSection"), {
  loading: () => <div className="h-96 animate-pulse bg-gray-100" />
});
const ProductGridSection = dynamic(() => import("@/components/home/ProductGridSection"), {
  loading: () => <div className="h-64 animate-pulse bg-gray-100" />
});

import { getSiteSetting } from "@/app/actions/settings";
import { getLatestNews } from "@/app/actions/news";
import { getCustomerPricingData } from "@/app/actions/customer-pricing";
import { db } from "@/lib/db";
import { memoryCache } from "@/lib/cache";
import { PricingProvider } from "@/lib/PricingContext";
import {
  getJakartaDateString,
  getProductDiscountStatus,
  findApplicableProductDiscount,
} from "@/lib/pricing";
import FlashSaleSection from "@/components/home/FlashSaleSection";

// Cache homepage data via in-memory cache
function getClientProjects() {
    return memoryCache.getOrFetch('client-projects', () =>
        db.clientProject.findMany({
            orderBy: [{ order: "asc" }, { createdAt: "desc" }],
            where: { isVisible: true }
        }),
        3600
    );
}

function getActiveBanners() {
    return memoryCache.getOrFetch('active-banners', () =>
        db.banner.findMany({
            where: { isActive: true },
            orderBy: { order: "asc" }
        }),
        3600
    );
}

function getReadyStockProtection() {
    return memoryCache.getOrFetch('ready-stock-protection', () =>
        db.product.findMany({
            where: { 
                availableToSell: { gt: 0 },
                isVisible: true,
                OR: [
                    { category: { contains: 'MCB', mode: 'insensitive' } },
                    { category: { contains: 'MCCB', mode: 'insensitive' } },
                    { category: { contains: 'ACB', mode: 'insensitive' } },
                    { category: { contains: 'RCBO', mode: 'insensitive' } },
                    { category: { contains: 'Proteksi', mode: 'insensitive' } }
                ]
            },
            take: 50,
            orderBy: { availableToSell: 'desc' }
        }),
        1800
    );
}

function getReadyStockControl() {
    return memoryCache.getOrFetch('ready-stock-control', () =>
        db.product.findMany({
            where: { 
                availableToSell: { gt: 0 },
                isVisible: true,
                OR: [
                    { category: { contains: 'Contactor', mode: 'insensitive' } },
                    { category: { contains: 'Relay', mode: 'insensitive' } },
                    { category: { contains: 'Inverter', mode: 'insensitive' } },
                    { category: { contains: 'VSD', mode: 'insensitive' } },
                    { category: { contains: 'Soft Starter', mode: 'insensitive' } },
                    { category: { contains: 'PLC', mode: 'insensitive' } },
                    { category: { contains: 'Kontrol', mode: 'insensitive' } }
                ]
            },
            take: 10,
            orderBy: { availableToSell: 'desc' }
        }),
        1800
    );
}

function getReadyStockLighting() {
    return memoryCache.getOrFetch('ready-stock-lighting', () =>
        db.product.findMany({
            where: { 
                availableToSell: { gt: 0 },
                isVisible: true,
                OR: [
                    { category: { contains: 'Lampu', mode: 'insensitive' } },
                    { category: { contains: 'LED', mode: 'insensitive' } },
                    { category: { contains: 'Lighting', mode: 'insensitive' } },
                    { brand: { contains: 'Philips', mode: 'insensitive' } }
                ]
            },
            take: 10,
            orderBy: { availableToSell: 'desc' }
        }),
        1800
    );
}

// Helper to mix products from different sub-categories to avoid one type dominating the list
function mixProducts(products: any[], keywordGroups: string[], limit: number = 7) {
  if (!products || products.length === 0) return [];
  
  const result: any[] = [];
  const usedIds = new Set<string>();

  // 1. First Pass: Take at least one from each keyword group if available
  keywordGroups.forEach(keyword => {
    const match = products.find(p => {
      if (usedIds.has(p.id)) return false;
      
      const name = p.name?.toLowerCase() || '';
      const cat = p.category?.toLowerCase() || '';
      const kw = keyword.toLowerCase();
      
      // Special logic for ACB: exclude ACC (Accessories)
      if (kw === 'acb') {
        return name.includes('acb') && !name.includes('acc') && !name.includes('accessory');
      }
      
      return name.includes(kw) || cat.includes(kw);
    });
    
    if (match) {
      result.push(match);
      usedIds.add(match.id);
    }
  });

  // 2. Second Pass: Fill the remaining slots with the highest stock items regardless of group
  for (const p of products) {
    if (result.length >= limit) break;
    if (!usedIds.has(p.id)) {
      result.push(p);
      usedIds.add(p.id);
    }
  }

  return result;
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Hokiindo Raya Shop - Distributor Siemens & Portable Tower Industri",
    description: "Hokiindo Raya adalah Distributor Siemens & Portable Tower Industri. Temukan berbagai produk electrical berkualitas tinggi untuk kebutuhan proyek Anda.",
    keywords: [
      "Distributor siemens",
      "low voltage",
      "komponen siemens",
      "air circuit breaker",
      "molded case circuit breaker",
      "miniature circuit breaker",
      "rcbo",
      "contactor",
      "overload relay",
      "portable lighting",
      "portable tower",
      "distributor resmi siemens",
      "alat kelistrikan industri",
      "distributor kelistrikan jakarta"
    ].join(", "),
    alternates: {
      canonical: 'https://shop.hokiindo.co.id',
    }
  };
}

export default async function Home() {
  // Fetch everything in one go
  const [
    savedGridSettings, 
    clientProjects, 
    latestNews, 
    activeBanners, 
    companyDetails, 
    rsProtection, 
    rsControl, 
    rsLighting,
    protectionBanner,
    controlBanner,
    lightingBanner,
    lowVoltageProducts,
    motorProducts,
    hidePriceRules,
    pricingData
  ] = await Promise.all([
    getSiteSetting("homepage_grid_categories"),
    getClientProjects(),
    getLatestNews(4),
    getActiveBanners(),
    getSiteSetting("company_details") as Promise<any>,
    getReadyStockProtection(),
    getReadyStockControl(),
    getReadyStockLighting(),
    getSiteSetting("homepage_banner_protection"),
    getSiteSetting("homepage_banner_control"),
    getSiteSetting("homepage_banner_lighting"),
    db.product.findMany({ 
      where: { 
        OR: [
            { category: { contains: 'Low Voltage', mode: 'insensitive' } }, 
            { name: { contains: 'Low Voltage', mode: 'insensitive' } },
            { category: { contains: 'MCB', mode: 'insensitive' } },
            { category: { contains: 'MCCB', mode: 'insensitive' } }
        ],
        brand: { contains: 'Siemens', mode: 'insensitive' },
        isVisible: true,
        availableToSell: { gt: 0 }
      },
      take: 7,
      orderBy: { availableToSell: 'desc' }
    }),
    db.product.findMany({ 
      where: { 
        OR: [
            { category: { contains: 'Motor', mode: 'insensitive' } }, 
            { name: { contains: 'Motor', mode: 'insensitive' } }
        ],
        isVisible: true,
        availableToSell: { gt: 0 }
      },
      take: 7,
      orderBy: { availableToSell: 'desc' }
    }),
    getSiteSetting("hide_price_rules"),
    getCustomerPricingData()
  ]);

  // Resolve active Flash Sale / Promo products for homepage section
  const productDiscounts = pricingData.productDiscounts || [];
  const todayJakarta = getJakartaDateString();
  const activeDiscountRules = productDiscounts.filter(
    (r) => getProductDiscountStatus(r, todayJakarta) === "ACTIVE"
  );

  let flashSaleProducts: {
    id: string;
    name: string;
    sku: string;
    brand: string | null;
    price: number;
    image: string | null;
    availableToSell: number;
    category: string | null;
  }[] = [];
  let totalPromoCount = 0;
  let nearestPromoEndDate: string | null = null;

  if (activeDiscountRules.length > 0) {
    const activeSkus = Array.from(
      new Set(activeDiscountRules.map((r) => r.sku.trim()).filter(Boolean))
    );

    if (activeSkus.length > 0) {
      const promoCandidates = await db.product.findMany({
        where: {
          isVisible: true,
          sku: { in: activeSkus, mode: "insensitive" },
        },
        select: {
          id: true,
          name: true,
          sku: true,
          brand: true,
          price: true,
          image: true,
          availableToSell: true,
          category: true,
        },
      });

      const matchedWithRule = promoCandidates
        .map((p) => {
          const rule = findApplicableProductDiscount(
            p.sku,
            p.availableToSell,
            activeDiscountRules,
            todayJakarta
          );
          return rule ? { product: p, rule } : null;
        })
        .filter(
          (
            item
          ): item is {
            product: (typeof promoCandidates)[number];
            rule: (typeof activeDiscountRules)[number];
          } => item !== null
        );

      matchedWithRule.sort((a, b) => {
        const aFlash = (a.rule.badgeLabel || "").toLowerCase().includes("flash") ? 0 : 1;
        const bFlash = (b.rule.badgeLabel || "").toLowerCase().includes("flash") ? 0 : 1;
        if (aFlash !== bFlash) return aFlash - bFlash;
        const aReady = (a.product.availableToSell || 0) > 0 ? 0 : 1;
        const bReady = (b.product.availableToSell || 0) > 0 ? 0 : 1;
        if (aReady !== bReady) return aReady - bReady;
        return (b.rule.updatedAt || "").localeCompare(a.rule.updatedAt || "");
      });

      totalPromoCount = matchedWithRule.length;
      flashSaleProducts = matchedWithRule.slice(0, 40).map((m) => m.product);

      const endDates = matchedWithRule
        .map((m) => m.rule.endDate?.trim())
        .filter((d): d is string => Boolean(d))
        .sort();
      nearestPromoEndDate = endDates[0] || null;
    }
  }

  // 1. Fetch specific protection products requested by user
  const protectionSkus = [
    '3WA1106-3CE62-0AA0',
    '5SL4110-7CC',
    '3VA1116-6EE36-0AA0',
    '5SV5342-0',
    '5SU9356-1KK16',
    '7KM3220-0BA01-1DA0'
  ];

  // 2. Fetch specific control products requested by user
  const controlSkus = [
    '3RH2140-1BF40',
    '3MH7922-0CT10',
    '3MV8100-0NL00',
    '3UF7010-1AU00-0',
    '3RB3026-1VB0',
    '3MU7110-0QA0'
  ];

  // 3. Fetch specific lighting products requested by user
  const lightingSkus = [
    'TL-500-4.2m-D/O',
    'TL-200',
    'PT-200',
    'PS-200',
    'S3',
    'TL-400'
  ];

  const [specificProtection, specificControl, specificLighting] = await Promise.all([
    db.product.findMany({ where: { sku: { in: protectionSkus }, isVisible: true } }),
    db.product.findMany({ where: { sku: { in: controlSkus }, isVisible: true } }),
    db.product.findMany({ where: { sku: { in: lightingSkus }, isVisible: true } })
  ]);

  // Sort them to match the user's requested order
  const orderedProtection = protectionSkus
    .map(sku => specificProtection.find(p => p.sku === sku))
    .filter(Boolean);

  const orderedControl = controlSkus
    .map(sku => specificControl.find(p => p.sku === sku))
    .filter(Boolean);

  const orderedLighting = lightingSkus
    .map(sku => specificLighting.find(p => p.sku === sku))
    .filter(Boolean);

  let gridCategories: any[] = [];

  if (savedGridSettings && Array.isArray(savedGridSettings) && savedGridSettings.length > 0) {
    const gridItems: { id: string, customName?: string }[] = savedGridSettings.map((item: any) => {
      if (typeof item === 'string') return { id: item };
      return { id: item.id, customName: item.customName };
    });

    if (gridItems.length > 0) {
      const ids = gridItems.map(i => i.id);
      const cats = await db.category.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, image: true }
      });

      gridCategories = gridItems
        .map(item => {
          const cat = cats.find(c => c.id === item.id);
          if (!cat) return null;
          return {
            ...cat,
            name: item.customName || cat.name,
            originalName: cat.name
          };
        })
        .filter(Boolean);
    }
  }

  // === JSON-LD Structured Data for Google ===
  const siteName = companyDetails?.siteTitle || companyDetails?.name || "Hokiindoshop";
  const siteDescription = companyDetails?.description || "Distributor resmi produk Siemens Electrical Indonesia. Jual MCB, MCCB, ACB, Contactor, VSD dan peralatan listrik berkualitas tinggi.";
  
  const organizationLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: siteName,
    url: 'https://shop.hokiindo.co.id',
    logo: 'https://shop.hokiindo.co.id/logo-H.png',
    description: siteDescription,
    contactPoint: {
      '@type': 'ContactPoint',
      telephone: companyDetails?.phone || '+62-21-385-7057',
      contactType: 'sales',
      areaServed: 'ID',
      availableLanguage: 'Indonesian',
    },
    address: {
      '@type': 'PostalAddress',
      streetAddress: companyDetails?.address || 'Roseville SOHO & Suite, Jl. Sunburst CBD, Jl. Kapten Soebijanto Djojohadikusumo No.8 Lot I, Lengkong Gudang, Kec. Serpong',
      addressLocality: 'Tangerang Selatan',
      addressRegion: 'Banten',
      addressCountry: 'ID',
      postalCode: '15321',
    },
    sameAs: [
      companyDetails?.instagram ? `https://instagram.com/${companyDetails.instagram.replace('@', '')}` : null,
      companyDetails?.facebook || null,
      companyDetails?.linkedin || null,
    ].filter(Boolean),
  };

  const websiteLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: siteName,
    url: 'https://shop.hokiindo.co.id',
    description: siteDescription,
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: 'https://shop.hokiindo.co.id/pencarian?q={search_term_string}',
      },
      'query-input': 'required name=search_term_string',
    },
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-red-50/30 selection:bg-red-500 selection:text-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteLd) }}
      />
      <SiteHeader />
      <HeroSlider banners={activeBanners} />
      <Suspense fallback={<div className="h-64 flex items-center justify-center"><div className="w-8 h-8 border-4 border-red-600 border-t-transparent rounded-full animate-spin" /></div>}>
        <CategorySection categories={gridCategories} title="Kategori Utama" hideViewAll={false} />
      <PricingProvider
        initialCustomer={pricingData.customer}
        initialMappings={pricingData.categoryMappings}
        initialDiscountRules={pricingData.discountRules}
        initialHidePriceRules={hidePriceRules as any}
        initialMarkupExemptions={pricingData.markupExemptions}
        initialProductDiscounts={productDiscounts}
      >
        <FlashSaleSection
          products={flashSaleProducts}
          totalCount={totalPromoCount}
          nearestEndDate={nearestPromoEndDate}
        />
        <div className="bg-gray-50 pb-12">
            <ProductGridSection 
                title="Proteksi" 
                subtitle="Solusi proteksi kelistrikan Siemens untuk keamanan instalasi industri dan bangunan Anda."
                viewAllLink="/pencarian?q=&category=Protection" 
                products={orderedProtection as any} 
                bannerImage={protectionBanner}
            />
            <ProductGridSection 
                title="Produk Kontrol" 
                subtitle="Teknologi kontrol presisi untuk otomatisasi mesin dan sistem kelistrikan masa depan."
                viewAllLink="/pencarian?q=&category=Control+Product" 
                products={orderedControl as any} 
                bannerImage={controlBanner}
            />
            <ProductGridSection 
                title="Lampu & Pencahayaan" 
                subtitle="Sistem pencahayaan hemat energi dan estetis untuk kenyamanan ruangan Anda."
                viewAllLink="/pencarian?q=&category=Mobile+Lighting" 
                products={orderedLighting as any} 
                bannerImage={lightingBanner}
            />
        </div>
        
        <PromoBanners />
        <ClientPortfolioSection projects={clientProjects} />
        
        <div className="bg-transparent py-4 relative z-10">
            <ProductGridSection 
                title="Highlight: Siemens Low Voltage" 
                subtitle="Komponen distribusi tegangan rendah dari Siemens dengan standar keamanan tingkat tinggi."
                viewAllLink="/pencarian?q=low+voltage" 
                products={lowVoltageProducts as any} 
            />
            <div className="h-8"></div>
            <ProductGridSection 
                title="Highlight: Motor Industri" 
                subtitle="Performa maksimal untuk penggerak mesin dan kebutuhan industri Anda."
                viewAllLink="/pencarian?q=motor" 
                products={motorProducts as any} 
            />
        </div>

        <NewsSection news={latestNews} />
      </PricingProvider>
      </Suspense>
      <Footer />
    </div>
  );
}

