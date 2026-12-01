import type { MaterialCategory } from "../types/farm";

export interface MaterialSpec {
  category: MaterialCategory;
  label: string;
  /** Unit construction cost in USD per m² of surface envelope */
  costPerM2: number;
  /** Structural durability score (0..100) */
  durability: number;
  /** Swatch hex color for UI reporting */
  swatchHex: string;
  keywords: string[];
}

export const MATERIAL_CATALOG: Record<MaterialCategory, MaterialSpec> = {
  concrete: {
    category: "concrete",
    label: "Concreto / Hormigón",
    costPerM2: 34,
    durability: 95,
    swatchHex: "#94a3b8",
    keywords: ["concreto", "hormigon", "hormigón", "concrete", "cemento", "cement", "mortero", "zapata"],
  },
  brick: {
    category: "brick",
    label: "Ladrillo / Mampostería",
    costPerM2: 28,
    durability: 86,
    swatchHex: "#c2410c",
    keywords: ["ladrillo", "brick", "bloque", "block", "mamposteria", "adobe", "arcilla", "terracota"],
  },
  stone: {
    category: "stone",
    label: "Piedra / Mampuesto",
    costPerM2: 32,
    durability: 94,
    swatchHex: "#78716c",
    keywords: ["piedra", "stone", "roca", "rock", "granito", "marmol", "pizarra", "grava"],
  },
  wood: {
    category: "wood",
    label: "Madera",
    costPerM2: 20,
    durability: 68,
    swatchHex: "#b45309",
    keywords: ["madera", "wood", "timber", "pino", "roble", "cedro", "tabla", "plywood", "oak"],
  },
  steel: {
    category: "steel",
    label: "Acero / Metal",
    costPerM2: 44,
    durability: 96,
    swatchHex: "#64748b",
    keywords: ["acero", "steel", "metal", "hierro", "iron", "aluminio", "chapa", "zinc", "galvanizado"],
  },
  glass: {
    category: "glass",
    label: "Vidrio / Policarbonato",
    costPerM2: 36,
    durability: 62,
    swatchHex: "#38bdf8",
    keywords: ["vidrio", "glass", "cristal", "ventana", "window", "policarbonato", "transparent"],
  },
  earth: {
    category: "earth",
    label: "Tierra / Terreno",
    costPerM2: 8,
    durability: 55,
    swatchHex: "#65a30d",
    keywords: ["tierra", "earth", "soil", "suelo", "pasto", "grass", "cesped", "terreno", "arena"],
  },
  generic: {
    category: "generic",
    label: "Material Estándar CAD",
    costPerM2: 22,
    durability: 75,
    swatchHex: "#cbd5e1",
    keywords: [],
  },
};

export const CONCRETE_FOUNDATION_COST_PER_M3 = 95;

/**
 * Resolves an IngeTrazo / glTF material name and optional PBR properties into
 * a semantic material category for real cost and gameplay calculations.
 */
export function classifyMaterial(
  rawName: string,
  pbr?: { metalness?: number; roughness?: number; opacity?: number; transparent?: boolean }
): MaterialSpec {
  const lower = (rawName || "").toLowerCase();

  for (const spec of Object.values(MATERIAL_CATALOG)) {
    if (spec.keywords.some((kw) => lower.includes(kw))) {
      return spec;
    }
  }

  // PBR property heuristic fallback if the user left a default material name
  if (pbr) {
    if (pbr.transparent || (pbr.opacity !== undefined && pbr.opacity < 0.82)) {
      return MATERIAL_CATALOG.glass;
    }
    if (pbr.metalness !== undefined && pbr.metalness >= 0.65) {
      return MATERIAL_CATALOG.steel;
    }
  }

  return MATERIAL_CATALOG.generic;
}
