'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { supabase } from '@/lib/supabase';
import RegistryCategoryFilter, {
  type ProductCategoryItem,
} from '@/components/RegistryCategoryFilter';
import {
  REGISTRY_MANIPULATE_CONFIG,
  getEffectiveOffsets,
} from '@/data/registryManipulate';
import {
  Layers,
  ArrowRight,
  Trophy,
  ShieldCheck,
  Grid,
  Loader2,
  Database,
} from 'lucide-react';

// =========================================================================
// TIPE DATA SESUAI SCHEMA SUPABASE (product_categories & card_registry)
// =========================================================================
interface ProductCategoryRow {
  id: string;
  name: string;
  slug: string;
  status: string | null;
  sub_types: string[];
}

interface CardRegistryRow {
  id: string;
  set_name: string;
  tcg_type: string | null;
  final_grade: number;
  front_image_url: string;
  is_frozen: boolean | null;
}

interface SubCategoryItem {
  id: string;
  slug: string;
  code: string;
  rawCode: string;
  name: string;
  totalSets: number;
  registeredSlabs: number;
  gemMint10: number;
  image: string;
  badge?: string;
}

interface MainCategory {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  accentColor: string;
  badgeBg: string;
  subCategories: SubCategoryItem[];
}

// =========================================================================
// HELPER GAMBAR & FORMATTER LABEL DINAMIS DARI DATABASE
// =========================================================================
const FALLBACK_CARD_IMAGE = '/images/home/card1.jpg';

// Helper otomatis merapikan teks sub_types database (misal: "ONE_PIECE" -> "One Piece", "POKEMON" -> "Pokemon")
function formatSubTypeLabel(raw: string): string {
  if (!raw) return '';
  return raw
    .trim()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function resolveValidImageUrl(url: string | null | undefined): string {
  if (!url) return FALLBACK_CARD_IMAGE;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return trimmed;

  try {
    const parsed = new URL(trimmed);

    if (parsed.hostname === 'drive.google.com' || parsed.hostname === 'docs.google.com') {
      const match = parsed.pathname.match(/\/file\/d\/([^/]+)/);
      const queryId = parsed.searchParams.get('id');
      const fileId = match?.[1] || queryId;

      if (fileId) {
        return `https://lh3.googleusercontent.com/d/${fileId}`;
      }
    }

    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
  } catch {}

  return FALLBACK_CARD_IMAGE;
}

function slugify(text: string): string {
  return encodeURIComponent(text.trim().toLowerCase().replace(/[\s_]+/g, '-'));
}

function getCategoryTheme(slug: string, index: number) {
  const s = slug.toLowerCase();
  if (s.includes('tcg') || index === 0) {
    return {
      accentColor: 'text-red-500',
      badgeBg: 'bg-red-500/15 border-red-500/30 text-red-600 dark:text-red-400',
      subtitle: 'Kategori kartu permainan koleksi resmi yang telah melalui audit forensik dan enkapsulasi slab ICS.',
    };
  }
  if (s.includes('figure') || index === 1) {
    return {
      accentColor: 'text-amber-500',
      badgeBg: 'bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-400',
      subtitle: 'Sertifikasi keaslian boks, segel pabrik, dan kondisi fisik action figure maupun art toys.',
    };
  }
  return {
    accentColor: 'text-emerald-500',
    badgeBg: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400',
    subtitle: 'Direktori item koleksi terstandarisasi dengan rekam jejak digital permanen di ICS Registry.',
  };
}

export default function CatalogPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSubType, setSelectedSubType] = useState<string>('all');

  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);
  const [cards, setCards] = useState<CardRegistryRow[]>([]);

  useEffect(() => {
    let isMounted = true;

    async function fetchCatalogData() {
      setLoading(true);
      setErrorMessage(null);
      try {
        const [catRes, cardsRes] = await Promise.all([
          supabase
            .from('product_categories')
            .select('id, name, slug, status, sub_types')
            .eq('status', 'Active')
            .order('name', { ascending: false }),
          supabase
            .from('card_registry')
            .select('id, set_name, tcg_type, final_grade, front_image_url, is_frozen')
            .eq('is_frozen', false),
        ]);

        if (!isMounted) return;

        if (catRes.error) {
          console.error('Error fetching product_categories:', catRes.error.message);
          setErrorMessage(`Gagal memuat product_categories: ${catRes.error.message}`);
        } else {
          setCategories((catRes.data as ProductCategoryRow[]) || []);
        }

        if (cardsRes.error) {
          console.error('Error fetching card_registry:', cardsRes.error.message);
        } else {
          setCards((cardsRes.data as CardRegistryRow[]) || []);
        }
      } catch (err) {
        console.error('Unexpected error loading Catalog:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    fetchCatalogData();
    return () => {
      isMounted = false;
    };
  }, []);

  // =========================================================================
  // AGREGASI DARI sub_types DATABASE + STATISTIK card_registry + MANIPULASI
  // =========================================================================
  const catalogData: MainCategory[] = useMemo(() => {
    const offsets = getEffectiveOffsets();
    const isManipulated = REGISTRY_MANIPULATE_CONFIG.enabled;

    const statsBySubType = new Map<
      string,
      {
        uniqueSets: Set<string>;
        slabsCount: number;
        gemMint10Count: number;
        sampleImage: string;
      }
    >();

    cards.forEach((card) => {
      const key = (card.tcg_type || 'OTHER').trim().toUpperCase();

      if (!statsBySubType.has(key)) {
        statsBySubType.set(key, {
          uniqueSets: new Set(),
          slabsCount: 0,
          gemMint10Count: 0,
          sampleImage: resolveValidImageUrl(card.front_image_url),
        });
      }

      const entry = statsBySubType.get(key)!;
      if (card.set_name?.trim()) {
        entry.uniqueSets.add(card.set_name.trim());
      }
      entry.slabsCount += 1;
      if (Number(card.final_grade) >= 10) {
        entry.gemMint10Count += 1;
      }

      const validImg = resolveValidImageUrl(card.front_image_url);
      if (entry.sampleImage === FALLBACK_CARD_IMAGE && validImg !== FALLBACK_CARD_IMAGE) {
        entry.sampleImage = validImg;
      }
    });

    // Bobot distribusi agar total seri, slab, dan Gem 10 per sub-tipe selaras dengan offset global
    const subTypeWeights: Record<string, { slabs: number; sets: number; gem10: number }> = {
      POKEMON: { slabs: 0.42, sets: 0.36, gem10: 0.44 },
      ONE_PIECE: { slabs: 0.28, sets: 0.26, gem10: 0.28 },
      YU_GI_OH: { slabs: 0.14, sets: 0.18, gem10: 0.13 },
      MAGIC_THE_GATHERING: { slabs: 0.08, sets: 0.1, gem10: 0.08 },
      DIGIMON: { slabs: 0.04, sets: 0.05, gem10: 0.04 },
      WEISS_SCHWARZ: { slabs: 0.04, sets: 0.03, gem10: 0.03 },
    };

    return categories.map((cat, idx) => {
      const theme = getCategoryTheme(cat.slug, idx);
      const subTypesList = Array.isArray(cat.sub_types) ? cat.sub_types : [];
      const activeSubTypesCount = Math.max(1, subTypesList.length);

      const subCategories: SubCategoryItem[] = subTypesList.map((rawSub) => {
        const upperKey = rawSub.trim().toUpperCase();
        const metric = statsBySubType.get(upperKey);

        const realSlabs = metric ? metric.slabsCount : 0;
        const realGemMint10 = metric ? metric.gemMint10Count : 0;
        const realSets = metric ? metric.uniqueSets.size : 0;

        const customWeight = subTypeWeights[upperKey];
        const fallbackWeight = 1 / activeSubTypesCount;

        const extraSlabs = isManipulated
          ? Math.round(offsets.totalSlabs * (customWeight ? customWeight.slabs : fallbackWeight))
          : 0;
        const extraSets = isManipulated
          ? Math.max(1, Math.round(offsets.officialSets * (customWeight ? customWeight.sets : fallbackWeight)))
          : 0;
        const extraGem10 = isManipulated
          ? Math.round(offsets.gemMint10Cards * (customWeight ? customWeight.gem10 : fallbackWeight))
          : 0;

        const registeredSlabs = realSlabs + extraSlabs;
        const gemMint10 = realGemMint10 + extraGem10;
        const totalSets = realSets + extraSets;

        const badge =
          registeredSlabs >= 50
            ? 'HIGH VOLUME'
            : registeredSlabs >= 10
              ? 'POPULAR'
              : registeredSlabs > 0
                ? 'ACTIVE'
                : undefined;

        return {
          id: `${cat.slug}-${slugify(upperKey)}`,
          slug: slugify(upperKey),
          code: upperKey,
          rawCode: upperKey,
          name: formatSubTypeLabel(upperKey),
          totalSets,
          registeredSlabs,
          gemMint10,
          image: metric?.sampleImage || FALLBACK_CARD_IMAGE,
          badge,
        };
      });

      return {
        id: cat.id,
        slug: cat.slug,
        title: cat.name,
        subtitle: theme.subtitle,
        accentColor: theme.accentColor,
        badgeBg: theme.badgeBg,
        subCategories,
      };
    });
  }, [categories, cards]);

  const filteredCatalog = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return catalogData
      .filter((cat) => selectedCategory === 'all' || cat.slug === selectedCategory)
      .map((cat) => ({
        ...cat,
        subCategories: cat.subCategories.filter(
          (sub) =>
            (selectedSubType === 'all' || sub.rawCode.toUpperCase() === selectedSubType.toUpperCase()) &&
            (!query ||
              sub.name.toLowerCase().includes(query) ||
              sub.rawCode.toLowerCase().includes(query) ||
              cat.title.toLowerCase().includes(query))
        ),
      }))
      .filter((cat) => cat.subCategories.length > 0);
  }, [catalogData, selectedCategory, selectedSubType, searchQuery]);

  const { showCatalogSubTypeSetCount, showCatalogSubTypeSlabCount } =
    REGISTRY_MANIPULATE_CONFIG.visibility;

  return (
    <div className="bg-surface text-foreground-hitam min-h-screen pt-28 md:pt-52 pb-20 transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-6 space-y-12">

        {/* HERO HEADER */}
        <div className="text-center max-w-3xl mx-auto space-y-3">
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-accent-soft border border-accent-border text-[11px] font-extrabold text-accent uppercase tracking-widest">
            <Grid className="w-3.5 h-3.5 text-accent" />
            KATALOG KATEGORI & SUB-KATEGORI
          </span>

          <h1 className="text-3xl sm:text-5xl font-extrabold text-foreground-hitam tracking-tight leading-tight">
            Direktori Katalog <span className="text-accent">Set Registry ICS</span>
          </h1>

          <p className="text-muted-hitam text-xs sm:text-sm leading-relaxed">
            Pilih kategori koleksi utama dan jelajahi sub-kategori franchise untuk melihat daftar set, populasi sertifikat, serta klasemen kolektor.
          </p>
        </div>

        {/* ========================================================================= */}
        {/* KONTROL FILTER KATEGORI & SUB-KATEGORI TERPUSAT                           */}
        {/* ========================================================================= */}
        <RegistryCategoryFilter
          selectedCategory={selectedCategory}
          onCategoryChange={setSelectedCategory}
          selectedSubType={selectedSubType}
          onSubTypeChange={setSelectedSubType}
          categories={categories}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Cari sub-kategori atau franchise..."
        />

        {/* CATEGORY SECTIONS */}
        {loading ? (
          <div className="bg-card-putih border border-line-putih rounded-3xl p-16 flex flex-col items-center justify-center text-muted-hitam gap-3 shadow-xs">
            <Loader2 className="w-7 h-7 animate-spin text-accent" />
            <span className="text-xs font-medium">Memuat direktori kategori dari database...</span>
          </div>
        ) : errorMessage ? (
          <div className="bg-card-putih border border-red-500/40 rounded-3xl p-10 text-center space-y-2">
            <p className="text-sm font-bold text-red-500">{errorMessage}</p>
          </div>
        ) : filteredCatalog.length === 0 ? (
          <div className="bg-card-putih border border-line-putih rounded-3xl p-12 text-center space-y-3">
            <Database className="w-8 h-8 text-subtle-hitam mx-auto" />
            <p className="text-sm font-bold text-foreground-hitam">Kategori atau sub-kategori tidak ditemukan</p>
          </div>
        ) : (
          <div className="space-y-14">
            {filteredCatalog.map((category) => (
              <section key={category.id} className="space-y-6">

                {/* Category Header Banner */}
                <div className="bg-card-hitam border border-line-hitam rounded-3xl p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl backdrop-blur-md">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2.5">
                      <Layers className={`w-5 h-5 ${category.accentColor}`} />
                      <h2 className="text-xl sm:text-2xl font-extrabold text-foreground-putih tracking-tight">
                        {category.title}
                      </h2>
                    </div>
                    <p className="text-xs text-muted-putih max-w-2xl leading-relaxed">
                      {category.subtitle}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-mono font-bold text-foreground-putih bg-elevated-hitam border border-line-hitam-soft px-3.5 py-2 rounded-xl">
                      {category.subCategories.length} Sub-Kategori
                    </span>
                  </div>
                </div>

                {/* SINGLE ROW HORIZONTAL SCROLLING CONTAINER (1 Baris Saja) */}
                <div className="relative pt-2">
                  <div className="flex items-center gap-6 overflow-x-auto pb-4 pt-1 px-1 scrollbar-thin scrollbar-thumb-red-600/35">
                    {category.subCategories.map((sub) => (
                      <Link
                        key={sub.id}
                        href={`/set-registry/detail/${sub.slug}`}
                        className="group shrink-0 w-[270px] sm:w-[290px] bg-card-putih border border-line-putih hover:border-red-500/50 rounded-3xl p-4 flex flex-col justify-between space-y-4 shadow-xs hover:shadow-xl hover:-translate-y-1 transition-all duration-300"
                      >
                        <div className="space-y-3">
                          <div className="relative aspect-[4/3] w-full rounded-2xl bg-elevated-putih border border-line-putih-soft p-4 flex items-center justify-center overflow-hidden">
                            <Image
                              src={sub.image}
                              alt={sub.name}
                              width={140}
                              height={180}
                              className="object-contain max-h-full group-hover:scale-108 transition-transform duration-300 drop-shadow-md"
                            />
                            <span className="absolute top-3 left-3 text-[10px] font-mono font-black bg-card-hitam text-foreground-putih border border-line-hitam px-2.5 py-1 rounded-lg shadow">
                              {sub.code}
                            </span>
                            {sub.badge && (
                              <span className={`absolute top-3 right-3 text-[9px] font-extrabold px-2 py-0.5 rounded-md border ${category.badgeBg}`}>
                                {sub.badge}
                              </span>
                            )}
                          </div>

                          <div className="space-y-1 px-1">
                            <div className="flex items-center justify-between text-[11px] font-mono text-subtle-hitam">
                              <span>{category.title}</span>
                              {showCatalogSubTypeSetCount && (
                                <span>{sub.totalSets.toLocaleString('id-ID')} Seri / Set</span>
                              )}
                            </div>
                            <h3 className="text-base font-extrabold text-foreground-hitam group-hover:text-accent transition-colors line-clamp-2 leading-snug">
                              {sub.name}
                            </h3>
                          </div>
                        </div>

                        <div className="space-y-3 pt-2 border-t border-line-putih-soft px-1">
                          {(showCatalogSubTypeSlabCount || REGISTRY_MANIPULATE_CONFIG.enabled) && (
                            <div className="flex items-center justify-between text-[11px] font-mono">
                              {showCatalogSubTypeSlabCount ? (
                                <span className="text-muted-hitam flex items-center gap-1">
                                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                  <strong className="text-foreground-hitam">
                                    {sub.registeredSlabs.toLocaleString('id-ID')}
                                  </strong>{' '}
                                  Slabs
                                </span>
                              ) : (
                                <span className="text-muted-hitam flex items-center gap-1">
                                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                  <strong className="text-foreground-hitam">Terverifikasi</strong>
                                </span>
                              )}
                              <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1 font-bold">
                                <Trophy className="w-3.5 h-3.5" />
                                {sub.gemMint10.toLocaleString('id-ID')} Gem 10
                              </span>
                            </div>
                          )}

                          <div className="w-full py-2 px-3 rounded-xl bg-elevated-putih group-hover:bg-red-600 text-foreground-hitam group-hover:text-white text-xs font-bold flex items-center justify-between transition-colors">
                            <span>Jelajahi Sub-Kategori</span>
                            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>

                  {category.subCategories.length > 4 && (
                    <p className="text-[11px] text-muted-hitam text-right italic pt-1">
                      {category.subCategories.length} Total
                    </p>
                  )}
                </div>

              </section>
            ))}
          </div>
        )}

      </div>
    </div>
  );
}