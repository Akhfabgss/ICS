// src/config/registryManipulate.ts

export interface RegistryManipulateConfig {
  // Saklar utama: ubah ke false untuk mematikan seluruh manipulasi sekaligus
  enabled: boolean;

  // 1. Offset statistik global (Home & Pop Report)
  offsets: {
    totalSlabs: number;       // misal: 400
    officialSets: number;     // misal: 45
    registeredCollectors: number; // misal: 130
    gemMint10Cards: number;   // misal: 80
    verifiedSlabs: number;    // misal: 400
  };
  

  // 2. Pengaturan tampilan / penyembunyian bagian yang rawan tidak sinkron
  visibility: {
    showPopReportPaginationTotal: boolean; // false = sembunyikan "dari X data Pop Report"
    showCatalogSubTypeSetCount: boolean;   // false = sembunyikan hitungan set per sub-tipe bila perlu
    showCatalogSubTypeSlabCount: boolean;  // false = sembunyikan hitungan slab per sub-tipe bila perlu
    showFeaturedSetsSection: boolean;      // false = sembunyikan Set Populer di Home bila perlu
  };

  // 3. Pengaturan estimasi peringkat di Klasemen (saat belum login / kolektor baru)
  leaderboard: {
    showGuestOrNewcomerEstimate: boolean;
    defaultNewcomerRankOffset: number; // misal: +10 dari total kolektor terdaftar (sekitar #140)
    minNewcomerRank: number;           // misal: 140
  };

  // 4. Pengaturan manipulasi tabel & pagination Pop Report
  popReportTable: {
    loadingLoopWhenExhausted: boolean; // true = data real tampil normal, tapi klik Next melewati batas data real akan loading forever
    fakeTotalPages: number;           // misal: 24 (0 = ikut jumlah data asli)
  };
}

export const REGISTRY_MANIPULATE_CONFIG: RegistryManipulateConfig = {
  enabled: true,

  offsets: {
    totalSlabs: 400,
    officialSets: 45,
    registeredCollectors: 130,
    gemMint10Cards: 80,
    verifiedSlabs: 400,
  },

  visibility: {
    showPopReportPaginationTotal: false,
    showCatalogSubTypeSetCount: true,
    showCatalogSubTypeSlabCount: true,
    showFeaturedSetsSection: true,
  },

  leaderboard: {
    showGuestOrNewcomerEstimate: true,
    defaultNewcomerRankOffset: 10,
    minNewcomerRank: 140,
  },

  popReportTable: {
    loadingLoopWhenExhausted: true,
    fakeTotalPages: 24,
  },
};

export function getEffectiveOffsets() {
  if (!REGISTRY_MANIPULATE_CONFIG.enabled) {
    return {
      totalSlabs: 0,
      officialSets: 0,
      registeredCollectors: 0,
      gemMint10Cards: 0,
      verifiedSlabs: 0,
    };
  }
  return REGISTRY_MANIPULATE_CONFIG.offsets;
}

export function getManipulatedCollectorCount(realCollectorCount: number): number {
  const { registeredCollectors } = getEffectiveOffsets();
  return Math.max(0, realCollectorCount + registeredCollectors);
}

export function getNewcomerEstimatedRank(realCollectorCount: number): number {
  if (!REGISTRY_MANIPULATE_CONFIG.enabled || !REGISTRY_MANIPULATE_CONFIG.leaderboard.showGuestOrNewcomerEstimate) {
    return Math.max(1, realCollectorCount + 1);
  }
  const totalManipulatedCollectors = getManipulatedCollectorCount(realCollectorCount);
  const candidate = totalManipulatedCollectors + REGISTRY_MANIPULATE_CONFIG.leaderboard.defaultNewcomerRankOffset;
  return Math.max(REGISTRY_MANIPULATE_CONFIG.leaderboard.minNewcomerRank, candidate);
}