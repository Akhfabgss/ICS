'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { supabase } from '@/lib/supabase';
import RegistryCategoryFilter, {
  type ProductCategoryItem,
  matchItemCategory,
} from '@/components/RegistryCategoryFilter';
import {
  REGISTRY_MANIPULATE_CONFIG,
  getEffectiveOffsets,
} from '@/data/registryManipulate';
import {
  BarChart3,
  ArrowLeft,
  Loader2,
  Database,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

// =========================================================================
// TIPE DATA SESUAI SCHEMA SUPABASE (card_registry & product_categories)
// =========================================================================
interface CardRegistryRow {
  id: string;
  cert_number: string;
  card_name: string;
  set_name: string;
  card_number: string | null;
  tcg_type: string | null;
  final_grade: number;
  front_image_url: string;
  is_frozen: boolean | null;
}

interface ProductCategoryRow {
  id: string;
  name: string;
  slug: string;
  sub_types: string[];
}

interface PopReportItem {
  id: string;
  tcgCategory: 'pokemon' | 'onepiece' | 'yugioh' | 'other';
  rawTcgType: string;
  certNumber: string;
  cardName: string;
  setName: string;
  totalPop: number;
  grade10: number;
  grade95: number;
  grade90: number;
  gradeBelow9: number;
  gemMintRatio: string;
  image: string;
}

const PAGE_SIZE = 20;

// =========================================================================
// HELPER GAMBAR & NORMALISASI KATEGORI
// =========================================================================
const FALLBACK_CARD_IMAGE = '/images/home/card1.jpg';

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

function normalizeTcgCategory(tcgType: string | null): 'pokemon' | 'onepiece' | 'yugioh' | 'other' {
  const val = (tcgType || '').toUpperCase();
  if (val.includes('POKEMON') || val.includes('POKÉMON')) return 'pokemon';
  if (val.includes('ONE_PIECE') || val.includes('ONE PIECE') || val === 'OP') return 'onepiece';
  if (val.includes('YUGIOH') || val.includes('YU-GI-OH') || val === 'YGO') return 'yugioh';
  return 'other';
}

export default function PopReportPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSubType, setSelectedSubType] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // State Data Database
  const [loading, setLoading] = useState(true);
  const [cards, setCards] = useState<CardRegistryRow[]>([]);
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);

  const tableManipulate = REGISTRY_MANIPULATE_CONFIG.popReportTable ?? {
    loadingLoopWhenExhausted: false,
    fakeTotalPages: 0,
  };
  const isManipulateEnabled = REGISTRY_MANIPULATE_CONFIG.enabled;

  useEffect(() => {
    let isMounted = true;

    async function fetchPopReportData() {
      setLoading(true);
      try {
        const [cardsRes, catRes] = await Promise.all([
          supabase
            .from('card_registry')
            .select(
              'id, cert_number, card_name, set_name, tcg_type, final_grade, front_image_url, is_frozen'
            )
            .eq('is_frozen', false),
          supabase
            .from('product_categories')
            .select('id, name, slug, sub_types')
            .eq('status', 'Active'),
        ]);

        if (!isMounted) return;

        if (cardsRes.error) {
          console.error('Error fetching card_registry:', cardsRes.error.message);
        } else {
          setCards((cardsRes.data as CardRegistryRow[]) || []);
        }

        if (catRes.error) {
          console.error('Error fetching product_categories:', catRes.error.message);
        } else {
          setCategories((catRes.data as ProductCategoryRow[]) || []);
        }
      } catch (err) {
        console.error('Unexpected error loading Pop Report:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    fetchPopReportData();
    return () => {
      isMounted = false;
    };
  }, []);

  // =========================================================================
  // 1. STATS OVERVIEW GLOBAL (TERPUSAT DI registryManipulate.ts)
  // =========================================================================
  const globalStats = useMemo(() => {
    const offsets = getEffectiveOffsets();
    const realTotalGraded = cards.length;
    const realTotalGemMint10 = cards.filter((c) => Number(c.final_grade) >= 10).length;
    const realTotalSets = new Set(cards.map((c) => c.set_name.trim()).filter(Boolean)).size;

    const totalGraded = realTotalGraded + offsets.totalSlabs;
    const totalGemMint10 = realTotalGemMint10 + offsets.gemMint10Cards;
    const totalSets = realTotalSets + offsets.officialSets;

    const ratioGemMint10 =
      totalGraded > 0 ? `${((totalGemMint10 / totalGraded) * 100).toFixed(1)}%` : '0.0%';

    return {
      totalGraded,
      totalGemMint10,
      ratioGemMint10,
      totalSets,
    };
  }, [cards]);

  // =========================================================================
  // 2. AGREGASI POP REPORT PER KARTU & SET (DATA REAL)
  // =========================================================================
  const popData: PopReportItem[] = useMemo(() => {
    const grouped = new Map<
      string,
      {
        id: string;
        tcgCategory: 'pokemon' | 'onepiece' | 'yugioh' | 'other';
        rawTcgType: string;
        certNumber: string;
        cardName: string;
        setName: string;
        totalPop: number;
        grade10: number;
        grade95: number;
        grade90: number;
        gradeBelow9: number;
        image: string;
      }
    >();

    cards.forEach((card) => {
      const cleanSet = card.set_name.trim();
      const cleanCert = card.cert_number.trim();
      const cleanName = card.card_name.trim();
      const cleanNo = (card.card_number || '').trim();
      const key = `${cleanSet.toLowerCase()}::${cleanNo.toLowerCase()}::${cleanName.toLowerCase()}`;

      const formattedCardTitle = cleanNo
        ? `${cleanName} ${cleanNo.startsWith('#') ? cleanNo : `#${cleanNo}`}`
        : cleanName;

      if (!grouped.has(key)) {
        grouped.set(key, {
          id: key,
          tcgCategory: normalizeTcgCategory(card.tcg_type),
          rawTcgType: card.tcg_type || 'OTHER',
          cardName: formattedCardTitle,
          certNumber: cleanCert,
          setName: cleanSet,
          totalPop: 0,
          grade10: 0,
          grade95: 0,
          grade90: 0,
          gradeBelow9: 0,
          image: resolveValidImageUrl(card.front_image_url),
        });
      }

      const entry = grouped.get(key)!;
      const grade = Number(card.final_grade || 0);

      entry.totalPop += 1;
      if (grade >= 10) {
        entry.grade10 += 1;
      } else if (grade >= 9.5) {
        entry.grade95 += 1;
      } else if (grade >= 9.0) {
        entry.grade90 += 1;
      } else {
        entry.gradeBelow9 += 1;
      }

      const validImg = resolveValidImageUrl(card.front_image_url);
      if (entry.image === FALLBACK_CARD_IMAGE && validImg !== FALLBACK_CARD_IMAGE) {
        entry.image = validImg;
      }
    });

    return Array.from(grouped.values())
      .sort((a, b) => b.totalPop - a.totalPop || b.grade10 - a.grade10)
      .map((item) => {
        const ratio =
          item.totalPop > 0 ? `${((item.grade10 / item.totalPop) * 100).toFixed(1)}%` : '0.0%';
        return {
          ...item,
          gemMintRatio: ratio,
        };
      });
  }, [cards]);

  // Filter berdasarkan kategori, sub-kategori terpusat & pencarian
  const filteredPop = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return popData.filter((item) => {
      const matchesCategory = matchItemCategory(
        item.rawTcgType,
        selectedCategory,
        selectedSubType,
        categories
      );
      const matchesSearch =
        !query ||
        item.cardName.toLowerCase().includes(query) ||
        item.certNumber.toLowerCase().includes(query) ||
        item.setName.toLowerCase().includes(query) ||
        item.rawTcgType.toLowerCase().includes(query);
      return matchesCategory && matchesSearch;
    });
  }, [popData, selectedCategory, selectedSubType, categories, searchQuery]);

  // Reset ke halaman 1 saat filter atau pencarian berubah
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategory, selectedSubType]);

  const realTotalPages = Math.max(1, Math.ceil(filteredPop.length / PAGE_SIZE));
  const totalPages =
    isManipulateEnabled && tableManipulate.fakeTotalPages > 0
      ? Math.max(realTotalPages, tableManipulate.fakeTotalPages)
      : realTotalPages;

  const safeCurrentPage = Math.min(currentPage, totalPages);

  // Cek apakah halaman saat ini sudah melewati data real yang ada
  const isBeyondRealData =
    !loading &&
    filteredPop.length > 0 &&
    (safeCurrentPage - 1) * PAGE_SIZE >= filteredPop.length;

  const isExhaustedLoadingLoop =
    isManipulateEnabled &&
    tableManipulate.loadingLoopWhenExhausted &&
    isBeyondRealData;

  const paginatedPop = useMemo(() => {
    const startIndex = (safeCurrentPage - 1) * PAGE_SIZE;
    return filteredPop.slice(startIndex, startIndex + PAGE_SIZE);
  }, [filteredPop, safeCurrentPage]);

  const visiblePageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages = new Set<number>([1, totalPages]);
    for (let p = safeCurrentPage - 1; p <= safeCurrentPage + 1; p += 1) {
      if (p > 1 && p < totalPages) pages.add(p);
    }
    if (safeCurrentPage <= 3) {
      pages.add(2);
      pages.add(3);
      pages.add(4);
    }
    if (safeCurrentPage >= totalPages - 2) {
      pages.add(totalPages - 1);
      pages.add(totalPages - 2);
      pages.add(totalPages - 3);
    }
    return Array.from(pages).sort((a, b) => a - b);
  }, [totalPages, safeCurrentPage]);

  const startItemNumber = filteredPop.length === 0 ? 0 : (safeCurrentPage - 1) * PAGE_SIZE + 1;
  const endItemNumber = Math.min(safeCurrentPage * PAGE_SIZE, filteredPop.length);

  const showPaginationTotal = REGISTRY_MANIPULATE_CONFIG.visibility.showPopReportPaginationTotal;

  return (
    <div className="bg-surface text-foreground-hitam min-h-screen pt-28 pb-20 transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-6 space-y-12">

        {/* ========================================================================= */}
        {/* 1. BREADCRUMB & HERO HEADER                                               */}
        {/* ========================================================================= */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <Link
            href="/set-registry"
            className="inline-flex items-center gap-2 text-xs font-bold text-muted-hitam hover:text-accent transition-colors bg-card-putih border border-line-putih px-4 py-2 rounded-xl w-fit shadow-xs"
          >
            <ArrowLeft className="w-4 h-4" /> Kembali ke Set Registry
          </Link>

          <span className="text-xs font-semibold text-muted-hitam bg-elevated-putih border border-line-putih px-3 py-1.5 rounded-lg w-fit uppercase tracking-wider">
            SENSUS POPULASI RESMI ICS
          </span>
        </div>

        <div className="text-center max-w-3xl mx-auto space-y-3">
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-accent-soft border border-accent-border text-[11px] font-extrabold text-accent uppercase tracking-widest">
            <BarChart3 className="w-3.5 h-3.5 text-accent" />
            POPULATION REPORT & RARITY INDEX
          </span>

          <h1 className="text-3xl sm:text-5xl font-extrabold text-foreground-hitam tracking-tight leading-tight">
            ICS Population Report <br /><span className="text-accent">(Pop Report)</span>
          </h1>

          <p className="text-muted-hitam text-xs sm:text-sm leading-relaxed">
            Pantau sensus resmi distribusi grade dan tingkat kelangkaan setiap kartu yang telah lulus enkapsulasi forensik di laboratorium ICS.
          </p>
        </div>

        {/* ========================================================================= */}
        {/* 2. STATS OVERVIEW CARDS (TERPUSAT DI registryManipulate.ts)             */}
        {/* ========================================================================= */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-card-hitam border border-line-hitam rounded-2xl p-5 text-center space-y-1 shadow-xl backdrop-blur-md">
            <span className="text-2xl sm:text-3xl font-black text-foreground-putih font-mono">
              {loading ? '...' : globalStats.totalGraded.toLocaleString('id-ID')}
            </span>
            <span className="text-[11px] text-muted-putih block uppercase font-medium">TOTAL KARTU DI-GRADE</span>
          </div>

          <div className="bg-card-hitam border border-line-hitam rounded-2xl p-5 text-center space-y-1 shadow-xl backdrop-blur-md">
            <span className="text-2xl sm:text-3xl font-black text-amber-400 font-mono">
              {loading ? '...' : globalStats.totalGemMint10.toLocaleString('id-ID')}
            </span>
            <span className="text-[11px] text-muted-putih block uppercase font-medium">TOTAL GEM MINT 10</span>
          </div>

          <div className="bg-card-hitam border border-line-hitam rounded-2xl p-5 text-center space-y-1 shadow-xl backdrop-blur-md">
            <span className="text-2xl sm:text-3xl font-black text-emerald-400 font-mono">
              {loading ? '...' : globalStats.ratioGemMint10}
            </span>
            <span className="text-[11px] text-muted-hitam block uppercase font-medium">RATIO POPULATION 10</span>
          </div>

          <div className="bg-card-hitam border border-line-hitam rounded-2xl p-5 text-center space-y-1 shadow-xl backdrop-blur-md">
            <span className="text-2xl sm:text-3xl font-black text-red-500 font-mono">
              {loading ? '...' : globalStats.totalSets.toLocaleString('id-ID')}
            </span>
            <span className="text-[11px] text-muted-putih block uppercase font-medium">SET TCG TERDAFTAR</span>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* 3. KONTROL FILTER KATEGORI & SUB-KATEGORI TERPUSAT                        */}
        {/* ========================================================================= */}
        <RegistryCategoryFilter
          selectedCategory={selectedCategory}
          onCategoryChange={setSelectedCategory}
          selectedSubType={selectedSubType}
          onSubTypeChange={setSelectedSubType}
          categories={categories}
          onCategoriesLoaded={setCategories}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Cari nama kartu, set, atau tipe TCG..."
        />

        {/* ========================================================================= */}
        {/* 4. POPULATION REPORT TABLE + PAGINATION                                   */}
        {/* ========================================================================= */}
        <div className="bg-card-putih border border-line-putih rounded-3xl overflow-hidden shadow-sm">
          {loading || isExhaustedLoadingLoop ? (
            <div className="py-20 flex flex-col items-center justify-center text-muted-hitam gap-3 px-4">
              <Loader2 className="w-7 h-7 animate-spin text-accent" />
              <span className="text-xs font-medium">
                Memuat data sensus populasi kartu berikutnya...
              </span>
              <div className="w-full max-w-2xl space-y-2 pt-4">
                {[1, 2, 3, 4].map((skeletonIdx) => (
                  <div
                    key={skeletonIdx}
                    className="h-12 rounded-2xl bg-elevated-putih border border-line-putih-soft animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : filteredPop.length === 0 ? (
            <div className="py-16 text-center space-y-2 px-4">
              <Database className="w-8 h-8 text-subtle-hitam mx-auto" />
              <p className="text-sm font-bold text-foreground-hitam">Data Population Report tidak ditemukan</p>
              <p className="text-xs text-muted-hitam">
                Coba ubah kata kunci pencarian atau pilih filter kategori lain di atas.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-line-putih text-[10px] font-bold uppercase tracking-wider text-muted-hitam bg-elevated-putih">
                      <th className="py-4 px-6">DETAIL KARTU & SET</th>
                      <th className="py-4 px-6 text-center">TOTAL POP</th>
                      <th className="py-4 px-6 text-center text-amber-600 dark:text-amber-400">GRADE 10</th>
                      <th className="py-4 px-6 text-center text-emerald-600 dark:text-emerald-400">GRADE 9.5</th>
                      <th className="py-4 px-6 text-center text-muted-hitam">GRADE 9.0</th>
                      <th className="py-4 px-6 text-center text-subtle-hitam">&lt; GRADE 9</th>
                      <th className="py-4 px-6 text-right">GEM MINT RATIO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-putih-soft font-mono">
                    {paginatedPop.map((item) => (
                      <tr key={item.id} className="hover:bg-elevated-putih/70 transition-colors">

                        <td className="py-4 px-6 font-sans">
                          <div className="flex items-center gap-3">
                            <div className="w-14 h-18 bg-elevated-putih rounded border border-line-putih p-0.5 shrink-0 flex items-center justify-center overflow-hidden">
                              <Image src={item.image} alt={item.cardName} width={896} height={1200} className="w-full h-auto object-contain rounded-lg" />
                            </div>
                            <div>
                              <strong className="text-foreground-hitam font-bold block">{item.cardName}</strong>
                              <span className="text-[11px] text-muted-hitam block font-normal">{item.certNumber}</span>
                              <span className="text-[11px] text-muted-hitam block font-normal">{item.setName}</span>
                            </div>
                          </div>
                        </td>

                        <td className="py-4 px-6 text-center font-bold text-foreground-hitam text-sm">
                          {item.totalPop.toLocaleString('id-ID')}
                        </td>

                        <td className="py-4 px-6 text-center font-black text-amber-600 dark:text-amber-400 bg-amber-500/10">
                          {item.grade10.toLocaleString('id-ID')}
                        </td>

                        <td className="py-4 px-6 text-center font-bold text-emerald-600 dark:text-emerald-400">
                          {item.grade95.toLocaleString('id-ID')}
                        </td>

                        <td className="py-4 px-6 text-center text-muted-hitam">
                          {item.grade90.toLocaleString('id-ID')}
                        </td>

                        <td className="py-4 px-6 text-center text-subtle-hitam">
                          {item.gradeBelow9.toLocaleString('id-ID')}
                        </td>

                        <td className="py-4 px-6 text-right font-black text-accent font-sans">
                          <span className="bg-accent-soft border border-accent-border px-2.5 py-1 rounded-md text-xs">
                            {item.gemMintRatio}
                          </span>
                        </td>

                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Footer Pagination tetap bisa dipakai untuk kembali ke Prev / halaman sebelumnya */}
          {!loading && filteredPop.length > 0 && (
            <div className="px-6 py-4 bg-elevated-putih border-t border-line-putih flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
              <span className="text-muted-hitam">
                {showPaginationTotal ? (
                  <>
                    Menampilkan{' '}
                    <strong className="text-foreground-hitam font-mono">
                      {startItemNumber}–{endItemNumber}
                    </strong>{' '}
                    dari{' '}
                    <strong className="text-foreground-hitam font-mono">
                      {filteredPop.length.toLocaleString('id-ID')}
                    </strong>{' '}
                    data Pop Report ({PAGE_SIZE} per halaman)
                  </>
                ) : (
                  <>
                    Halaman{' '}
                    <strong className="text-foreground-hitam font-mono">
                      {safeCurrentPage}
                    </strong>{' '}
                    ({PAGE_SIZE} per halaman)
                  </>
                )}
              </span>

              <div className="flex items-center gap-1.5 flex-wrap justify-center">
                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  disabled={safeCurrentPage <= 1}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-card-putih border border-line-putih text-foreground-hitam font-bold disabled:opacity-40 disabled:cursor-not-allowed hover:border-accent transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" /> Prev
                </button>

                {visiblePageNumbers.map((page, index) => {
                  const prevPage = index > 0 ? visiblePageNumbers[index - 1] : null;
                  const showEllipsis = prevPage !== null && page - prevPage > 1;

                  return (
                    <div key={page} className="inline-flex items-center gap-1.5">
                      {showEllipsis && (
                        <span className="px-1.5 text-muted-hitam font-mono select-none">...</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setCurrentPage(page)}
                        className={`min-w-[34px] h-8 px-2.5 rounded-xl font-mono font-bold transition-colors cursor-pointer ${page === safeCurrentPage
                          ? 'bg-accent text-white shadow-xs'
                          : 'bg-card-putih border border-line-putih text-muted-hitam hover:text-foreground-hitam'
                          }`}
                      >
                        {page}
                      </button>
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                  disabled={safeCurrentPage >= totalPages}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-card-putih border border-line-putih text-foreground-hitam font-bold disabled:opacity-40 disabled:cursor-not-allowed hover:border-accent transition-colors cursor-pointer"
                >
                  Next <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}